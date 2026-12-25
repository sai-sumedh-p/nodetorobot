# Python side of the lab. Each "#=== path" section becomes one file on the
# import path. Learners' code runs in CPython; these modules connect it to the
# simulated ROS graph and reproduce how rclpy schedules callbacks.
#=== n2r_rt.py
"""Cooperative runtime: processes, green threads, blocking calls and imports."""
import ast
import array
import builtins
import collections
import importlib.abc
import importlib.machinery
import importlib.util
import linecache
import os
import sys
import time as _time
import traceback

out = []            # operations for the engine, in order
ready = collections.deque()
procs = {}
cur = None          # process whose code is running
waits = {}          # engine-side waits by id
_ids = 0
types = {}          # interface definitions
now_ms = 0.0
now_at = 0.0
speed = 0.0         # 0 in tests: time only moves when the engine says so
blocking_codes = set()
last_yield = _time.perf_counter()


def new_id():
    global _ids
    _ids += 1
    return _ids


def post(op, **kw):
    kw['op'] = op
    kw.setdefault('pid', cur.pid if cur else 0)
    out.append(kw)


def clock_ms():
    return now_ms + (_time.perf_counter() - now_at) * 1000 * speed


class Wait:
    """Something a green thread can wait for."""
    __slots__ = ('done', 'value', 'exc', 'tasks')

    def __init__(self):
        self.done = False
        self.value = None
        self.exc = None
        self.tasks = []

    def set(self, value=None, exc=None):
        if self.done:
            return
        self.done = True
        self.value = value
        self.exc = exc
        ready.extend(self.tasks)
        self.tasks.clear()

    def __await__(self):
        if not self.done:
            yield self
        if self.exc is not None:
            raise self.exc
        return self.value


class Task:
    __slots__ = ('coro', 'proc', 'waiting', 'throw', 'done', 'on_done', 'exc', 'dead')

    def __init__(self, coro, proc, on_done=None):
        self.coro = coro
        self.proc = proc
        self.waiting = None
        self.throw = None
        self.done = Wait()
        self.on_done = on_done
        self.exc = None
        self.dead = False
        proc.tasks.append(self)
        ready.append(self)


def step(task):
    global last_yield
    if task.dead or not task.proc.alive:
        return
    task.waiting = None
    last_yield = _time.perf_counter()
    prev = enter(task.proc)
    value = None
    try:
        if task.throw is not None:
            e, task.throw = task.throw, None
            w = task.coro.throw(e)
        else:
            w = task.coro.send(None)
        task.waiting = w
        if w.done:
            ready.append(task)
        else:
            w.tasks.append(task)
        return
    except StopIteration as s:
        value = s.value
    except BaseException as e:
        task.exc = e
    finally:
        enter(prev)
    task.dead = True
    if task in task.proc.tasks:
        task.proc.tasks.remove(task)
    if task.on_done:
        prev = enter(task.proc)
        try:
            task.on_done(task, value)
        finally:
            enter(prev)
    task.done.set(value)


def run_ready():
    while ready:
        step(ready.popleft())


def interrupt(task, exc):
    if task.waiting is not None and task in task.waiting.tasks:
        task.waiting.tasks.remove(task)
    task.throw = exc
    ready.append(task)


# ---- processes ----
class Environ(dict):
    """os.environ of one process."""
    copy = dict.copy

    def __setitem__(self, k, v):
        if not isinstance(v, str):
            raise TypeError(f'str expected, not {type(v).__name__}')
        dict.__setitem__(self, k, v)


os.getenv = lambda key, default=None: os.environ.get(key, default)


class Process:
    def __init__(self, m):
        self.pid = m['pid']
        self.argv = m['argv']
        self.env = m['env']
        self.environ = Environ(self.env)
        self.cwd = m['cwd']
        self.paths = m['paths']
        self.ifaces = set(m['ifaces'])
        self.ros = m['ros']
        self.rosargs = m['rosargs']
        self.packages = m.get('packages') or {}
        self.prefixes = m.get('prefixes') or []
        self.start = m.get('start')    # the start script of a package: spec, name, module, attr, path
        self.lacks = set(m.get('lacks') or [])    # modules that are not installed on this computer
        self.tasks = []
        self.alive = True
        self.mods = {}
        self.own = set()    # modules that belong to this process alone
        self.graph = m.get('graph') or {'nodes': [], 'topics': [], 'services': [], 'actions': []}
        self.graph_wait = Wait()
        self.nodes = {}
        self.entities = {}
        self.contexts = []
        self.executor = None
        self.main = None
        self.loggers = {}
        self.exit_hooks = []


ROS_MODS = {'rclpy', 'launch', 'launch_ros', 'launch_xml', 'launch_testing', 'ament_index_python', 'tf2_ros', 'tf2_geometry_msgs', 'tf_transformations', 'nav2_simple_commander', 'rcl_interfaces', 'moveit', 'moveit_configs_utils'}
_hidden = {}


_cwd = None


def enter(proc):
    """Switches module table, working directory and argv to a process."""
    global cur, _cwd
    prev = cur
    if proc is prev:
        return prev
    if prev is not None:
        for k in prev.own:
            if k in sys.modules:
                prev.mods[k] = sys.modules.pop(k)
    if _hidden:
        sys.modules.update(_hidden)
        _hidden.clear()
    cur = proc
    if proc is not None:
        sys.modules.update(proc.mods)
        sys.argv = proc.argv
        os.environ = proc.environ
        away = proc.lacks if proc.ros else proc.lacks | ROS_MODS
        for k in [k for k in sys.modules if k.split('.')[0] in away]:
            _hidden[k] = sys.modules.pop(k)
        if proc.cwd != _cwd:
            try:
                os.chdir(proc.cwd)
                _cwd = proc.cwd
            except OSError:
                pass
    return prev


class Stream:
    encoding = 'utf-8'
    errors = 'replace'
    closed = False

    def __init__(self, err):
        self.err = err

    def write(self, s):
        if cur and s:
            post('out', s=str(s), err=self.err)
        return len(s)

    def writelines(self, lines):
        for x in lines:
            self.write(x)

    def flush(self):
        pass

    def isatty(self):
        return False

    def fileno(self):
        raise OSError('no file descriptor')


def finish(proc, code):
    if not proc.alive:
        return
    prev = enter(proc)
    for h in proc.exit_hooks:
        try:
            h()
        except BaseException:
            pass
    sync_files()
    proc.alive = False
    for t in proc.tasks:
        t.dead = True
        try:
            t.coro.close()
        except BaseException:
            pass
    proc.tasks.clear()
    enter(prev)
    procs.pop(proc.pid, None)
    out.append({'op': 'exit', 'pid': proc.pid, 'code': code})


class Abort(BaseException):
    """A failed assertion in the C part of a program. Python cannot catch it."""


def exit_code(e):
    if e is None:
        return 0
    if isinstance(e, Abort):
        sys.stderr.write(f'python3: {e}\nAborted (core dumped)\n')
        return 134
    if isinstance(e, SystemExit):
        c = e.code
        if c is None:
            return 0
        if isinstance(c, int):
            return c
        sys.stderr.write(f'{c}\n')
        return 1
    sys.stderr.write(format_exc(e))
    return 130 if isinstance(e, KeyboardInterrupt) else 1


HOME = '/lib/n2r/'


def format_exc(e, seen=None):
    seen = seen or set()
    seen.add(id(e))
    text = ''
    cause = e.__cause__ or (None if e.__suppress_context__ else e.__context__)
    if cause is not None and id(cause) not in seen and not isinstance(cause, (StopIteration, GeneratorExit)):
        text = format_exc(cause, seen)
        text += '\nThe above exception was the direct cause of the following exception:\n\n' if e.__cause__ else '\nDuring handling of the above exception, another exception occurred:\n\n'
    frames = [f for f in traceback.extract_tb(e.__traceback__) if not f.filename.startswith((HOME, '<frozen')) and '/python3' not in f.filename.replace('/site-packages', '') or '/home/' in f.filename]
    begin = ''
    if frames and cur is not None and cur.start and frames[0].filename == cur.start['path']:
        begin, frames, e = through_script(cur.start, frames, e)
    if begin or frames:
        text += 'Traceback (most recent call last):\n' + begin + ''.join(traceback.StackSummary.from_list(frames).format(colorize=False))
    text += ''.join(traceback.format_exception_only(type(e), e, colorize=False))
    return text


def through_script(s, frames, e):
    """The start script of a package looks its function up with importlib. These are the lines of a real computer."""
    call = f"load_entry_point('{s['spec']}', 'console_scripts', '{s['name']}')"

    def at(file, line, where, code='', marks=''):
        return f'  File "{file}", line {line}, in {where}\n' + (f'    {code}\n' if code else '') + (f'    {marks}\n' if marks else '')

    def script(marks):
        return at(s['path'], 33, '<module>', f'sys.exit({call}())', ' ' * 9 + marks)
    if frames[0].lineno != 2:    # the function was found, and something went wrong in it
        return script('~' * len(call) + '^^'), frames[1:], e
    lib = '/usr/lib/python3.14/importlib'
    begin = script('~' * 16 + '^' * (len(call) - 16)) + at(s['path'], 25, 'importlib_load_entry_point', 'return next(matches).load()', ' ' * 7 + '~' * 18 + '^^')
    if len(frames) == 1 and isinstance(e, ImportError) and not isinstance(e, ModuleNotFoundError):
        begin += at(f'{lib}/metadata/__init__.py', 181, 'load', 'return functools.reduce(getattr, attrs, module)', ' ' * 7 + '~' * 16 + '^' * 24)
        return begin, [], AttributeError(f"module '{s['module']}' has no attribute '{s['attr']}'")
    boot = '<frozen importlib._bootstrap>'
    begin += at(f'{lib}/metadata/__init__.py', 179, 'load', "module = import_module(match.group('module'))")
    begin += at(f'{lib}/__init__.py', 88, 'import_module', 'return _bootstrap._gcd_import(name[level:], package, level)', ' ' * 7 + '~' * 22 + '^' * 30)
    begin += at(boot, 1406, '_gcd_import') + at(boot, 1371, '_find_and_load')
    if len(frames) == 1 and isinstance(e, ModuleNotFoundError):
        return begin + at(boot, 1335, '_find_and_load_unlocked'), [], e
    begin += at(boot, 1342, '_find_and_load_unlocked') + at(boot, 938, '_load_unlocked') + at('<frozen importlib._bootstrap_external>', 759, 'exec_module') + at(boot, 491, '_call_with_frames_removed')
    return begin, frames[1:], e


# ---- blocking calls ----
def blocking(fn):
    blocking_codes.add(fn.__code__)
    return fn


def is_blocking(coro):
    return getattr(coro, 'cr_code', None) in blocking_codes


async def aw(x):
    """Waits for x if it came from a blocking call, else hands it back."""
    if is_blocking(x):
        return await x
    return x


blocking_codes.add(aw.__code__)


@blocking
async def sleep_ms(ms):
    global last_yield
    w = Wait()
    ms = max(0, ms)
    i = new_id()
    waits[i] = w
    post('sleep', id=i, ms=ms)
    try:
        await w
    finally:
        waits.pop(i, None)


@blocking
async def ask(what, **kw):
    """Asks the simulated world something and waits for the answer."""
    w = Wait()
    i = new_id()
    waits[i] = w
    post('ask', id=i, what=what, **kw)
    try:
        return await w
    finally:
        waits.pop(i, None)


def wake_after(ms, wait, value='timeout'):
    i = new_id()
    waits[i] = (wait, value)
    post('sleep', id=i, ms=ms)
    return i


_ticks = 0


def tick():
    global _ticks
    _ticks += 1
    if _ticks & 1023 == 0 and _time.perf_counter() - last_yield > 4:
        raise RuntimeError('this loop ran for 4 seconds without sleeping or spinning. On a robot it would use 100% of a CPU core and block every other callback. Use a timer, rclpy.spin() or time.sleep() inside the loop.')


async def construct(cls, args, kwargs):
    if not isinstance(cls, type) or '__ainit__' not in dir(cls):
        return await aw(cls(*args, **kwargs))
    obj = cls.__new__(cls)
    r = await obj.__ainit__(*args, **kwargs)
    if r is not None:
        raise TypeError(f"__init__() should return None, not '{type(r).__name__}'")
    return obj


blocking_codes.add(construct.__code__)

builtins.__aw__ = aw
builtins.__tick__ = tick
builtins.__blocking__ = blocking
builtins.__construct__ = construct

ATTRS = {'spin', 'spin_once', 'spin_until_future_complete', 'spin_until_complete', 'sleep', 'sleep_for', 'sleep_until', 'wait_for_service', 'wait_for_server', 'wait_for_message', 'call', 'send_goal', 'lookup_transform',
         'plan', 'execute', 'set_from_ik', 'is_state_colliding', 'is_state_valid', 'check_collision', 'is_path_valid', 'waitUntilNav2Active', 'goToPose', 'goThroughPoses', 'followWaypoints', 'isTaskComplete', 'cancelTask', 'getPath', 'getPathThroughPoses', 'driveOnHeading', '_waitForInitialPose', '_waitForNodeToActivate', 'clearAllCostmaps', 'clearGlobalCostmap', 'clearLocalCostmap', 'backup', 'lifecycleStartup', 'lifecycleShutdown', 'changeMap'}
NAMES = {'sleep', 'spin', 'spin_once', 'spin_until_future_complete', 'input'}


def callee(node):
    f = node.func
    if isinstance(f, ast.Name):
        return f.id, None
    if isinstance(f, ast.Attribute):
        return f.attr, f.value
    return None, None


def blocks(node):
    name, recv = callee(node)
    if name is None:
        return False
    if recv is None:
        return name in NAMES
    if name in ATTRS:
        return True
    if name in ('join', 'wait') and not isinstance(recv, ast.Constant):
        text = ast.unparse(recv).lower()
        return 'thread' in text or 'event' in text or text in ('t', 'th')
    return False


class Scan(ast.NodeVisitor):
    """Collects, per function, the names it calls."""
    def __init__(self):
        self.funcs = []
        self.stack = []
        self.classes = []
        self.bases = {}

    def visit_ClassDef(self, n):
        self.bases[n.name] = [ast.unparse(b).split('.')[-1] for b in n.bases]
        self.classes.append(n.name)
        self.generic_visit(n)
        self.classes.pop()

    def visit_FunctionDef(self, n):
        rec = {'node': n, 'calls': set(), 'direct': False, 'yields': False, 'cls': self.classes[-1] if self.classes else None}
        self.funcs.append(rec)
        self.stack.append(rec)
        self.generic_visit(n)
        self.stack.pop()

    def visit_AsyncFunctionDef(self, n):
        self.stack.append({'calls': set(), 'direct': False, 'yields': False})
        self.generic_visit(n)
        self.stack.pop()

    def visit_Lambda(self, n):
        pass

    def visit_Yield(self, n):
        if self.stack:
            self.stack[-1]['yields'] = True
        self.generic_visit(n)

    visit_YieldFrom = visit_Yield

    def visit_Call(self, n):
        name, recv = callee(n)
        if self.stack and name:
            self.stack[-1]['calls'].add(name)
            if blocks(n):
                self.stack[-1]['direct'] = True
        self.generic_visit(n)


def analyse(sources):
    """Finds every function that can block, following calls between them."""
    funcs = []
    bases = {}
    for src in sources:
        try:
            tree = ast.parse(src)
        except (SyntaxError, ValueError):
            continue
        s = Scan()
        s.visit(tree)
        funcs += s.funcs
        bases.update(s.bases)
    names = set()
    classes = {c for c in ('MoveItPy',) if any(c in src for src in sources)}  # their constructors wait for the robot
    changed = True
    while changed:
        changed = False
        for f in funcs:
            n = f['node'].name
            if f['yields'] or any(isinstance(d, ast.Name) and d.id == 'property' for d in f['node'].decorator_list):
                continue
            if f['direct'] or f['calls'] & names or f['calls'] & classes:
                if n == '__init__':
                    if f['cls'] and f['cls'] not in classes:
                        classes.add(f['cls'])
                        changed = True
                elif n not in names:
                    names.add(n)
                    changed = True
        for c, bs in bases.items():
            if c not in classes and any(b in classes for b in bs):
                classes.add(c)
                changed = True
    return names, classes


class Rewrite(ast.NodeTransformer):
    """Turns blocking functions into coroutines and awaits calls to them."""
    def __init__(self, names, classes, top):
        self.names = names
        self.classes = classes
        self.awaits = [top]
        self.cls = [None]

    def visit_ClassDef(self, n):
        self.cls.append(n.name)
        self.awaits.append(False)
        self.generic_visit(n)
        self.awaits.pop()
        self.cls.pop()
        return n

    def visit_Lambda(self, n):
        self.awaits.append(False)
        self.generic_visit(n)
        self.awaits.pop()
        return n

    def visit_GeneratorExp(self, n):
        self.awaits.append(False)
        self.generic_visit(n)
        self.awaits.pop()
        return n

    def visit_AsyncFunctionDef(self, n):
        self.awaits.append(True)
        self.generic_visit(n)
        self.awaits.pop()
        return n

    def visit_FunctionDef(self, n):
        s = Scan()
        s.visit(ast.Module([n], []))
        own = s.funcs[0]
        init = n.name == '__init__' and self.cls[-1] in self.classes
        turn = not own['yields'] and (init or (n.name in self.names and (own['direct'] or bool(own['calls'] & (self.names | self.classes)))))
        self.awaits.append(turn)
        self.generic_visit(n)
        self.awaits.pop()
        if not turn:
            return n
        a = ast.AsyncFunctionDef(**{f: getattr(n, f, None) for f in ast.FunctionDef._fields})
        a.type_params = getattr(n, 'type_params', [])
        a.decorator_list = n.decorator_list + [ast.Name('__blocking__', ast.Load())]
        if init:
            a.name = '__ainit__'
        return ast.fix_missing_locations(ast.copy_location(a, n))

    def visit_While(self, n):
        self.generic_visit(n)
        t = ast.Expr(ast.Call(ast.Name('__tick__', ast.Load()), [], []))
        n.body.insert(0, ast.copy_location(t, n))
        return ast.fix_missing_locations(n)

    def visit_Call(self, n):
        self.generic_visit(n)
        name, recv = callee(n)
        if not self.awaits[-1] or name is None:
            return n
        if recv is None and name in self.classes:
            pos = ast.Tuple(n.args, ast.Load())
            keys = ast.Dict([None if k.arg is None else ast.Constant(k.arg) for k in n.keywords], [k.value for k in n.keywords])
            new = ast.Await(ast.Call(ast.Name('__construct__', ast.Load()), [n.func, pos, keys], []))
        elif name == '__init__' and isinstance(recv, ast.Call) and ast.unparse(recv.func) == 'super' and self.cls[-1] in self.classes:
            n.func.attr = '__init__'
            return n
        elif blocks(n) or name in self.names:
            new = ast.Await(ast.Call(ast.Name('__aw__', ast.Load()), [n], []))
        else:
            return n
        return ast.fix_missing_locations(ast.copy_location(new, n))


def compile_user(src, path, main=False):
    tree = ast.parse(src, path)
    names, classes = cur.names, cur.classes
    tree = Rewrite(names, classes, main).visit(tree)
    ast.fix_missing_locations(tree)
    linecache.cache.pop(path, None)
    return compile(tree, path, 'exec', flags=ast.PyCF_ALLOW_TOP_LEVEL_AWAIT if main else 0, dont_inherit=True)


# ---- imports ----
class UserLoader(importlib.abc.InspectLoader):
    def __init__(self, path):
        self.path = path

    def get_source(self, name):
        with open(self.path, encoding='utf-8') as f:
            return f.read()

    def exec_module(self, module):
        cur.own.add(module.__name__)
        exec(compile_user(self.get_source(module.__name__), self.path), module.__dict__)


class UserFinder(importlib.abc.MetaPathFinder):
    def find_spec(self, name, path, target=None):
        if cur is None:
            return None
        tail = name.split('.')[-1]
        for d in (path or cur.paths):
            if not (d.startswith('/home/') or d.startswith('/tmp')):
                continue
            pk = f'{d}/{tail}/__init__.py'
            if os.path.isfile(pk):
                return importlib.util.spec_from_file_location(name, pk, loader=UserLoader(pk), submodule_search_locations=[f'{d}/{tail}'])
            py = f'{d}/{tail}.py'
            if os.path.isfile(py):
                return importlib.util.spec_from_file_location(name, py, loader=UserLoader(py))
        return None


class RosGate(importlib.abc.MetaPathFinder):
    """Without a sourced setup file there is no rclpy, as on a real machine. And some modules have to be installed first."""
    def find_spec(self, name, path, target=None):
        if cur is not None and (name.split('.')[0] in cur.lacks or not cur.ros and name.split('.')[0] in ROS_MODS):
            raise ModuleNotFoundError(f"No module named '{name.split('.')[0]}'", name=name)
        return None


class InterfaceLoader(importlib.abc.Loader):
    def create_module(self, spec):
        return None

    def exec_module(self, module):
        import n2r_msgs
        parts = module.__name__.split('.')
        if parts[0] not in n2r_msgs.builtin:
            cur.own.add(module.__name__)
        if len(parts) == 1:
            module.__path__ = []
            return
        kind = parts[1]
        pre = f'{parts[0]}/{kind}/'
        names = sorted(k[len(pre):] for k in types if k.startswith(pre) and not types[k].get('part'))
        for n in names:
            setattr(module, n, n2r_msgs.get(pre + n))
        module.__all__ = names


class InterfaceFinder(importlib.abc.MetaPathFinder):
    def find_spec(self, name, path, target=None):
        parts = name.split('.')
        if cur is None or len(parts) > 2 or parts[0] not in cur.ifaces:
            return None
        if len(parts) == 2 and (parts[1] not in ('msg', 'srv', 'action') or not any(k.startswith(f'{parts[0]}/{parts[1]}/') for k in types)):
            return None
        return importlib.machinery.ModuleSpec(name, InterfaceLoader(), is_package=len(parts) == 1)


sys.meta_path[:0] = [RosGate(), InterfaceFinder(), UserFinder()]

# ---- time module ----

@blocking
async def _sleep(secs):
    if not isinstance(secs, (int, float)):
        raise TypeError(f"'{type(secs).__name__}' object cannot be interpreted as an integer")
    if secs < 0:
        raise ValueError('sleep length must be non-negative')
    await sleep_ms(secs * 1000)


_time.sleep = _sleep
_time.time = lambda: clock_ms() / 1000
_time.time_ns = lambda: int(clock_ms() * 1e6)
_real_perf = _time.perf_counter
_time.monotonic = lambda: clock_ms() / 1000 - 1.7e9


@blocking
async def _input(prompt=''):
    if prompt:
        sys.stdout.write(str(prompt))
    w = Wait()
    i = new_id()
    waits[i] = w
    post('input', id=i)
    line = await w
    if line is None:
        raise EOFError('EOF when reading a line')
    return line


builtins.input = _input

# ---- files written by learners ----
_open = builtins.open
_dirty = {}


def open_(file, mode='r', *a, **k):
    f = _open(file, mode, *a, **k)
    if cur is not None and isinstance(file, (str, os.PathLike)) and any(c in mode for c in 'wax+') and 'b' not in mode:
        p = os.path.abspath(file)
        if p.startswith(('/home/', '/tmp/')):
            _dirty[p] = None
    return f


builtins.open = open_


def sync_files():
    for p, old in list(_dirty.items()):
        try:
            with _open(p, encoding='utf-8') as f:
                t = f.read()
        except OSError:
            _dirty.pop(p, None)
            continue
        if t != old:
            _dirty[p] = t
            out.append({'op': 'file', 'pid': cur.pid if cur else 0, 'path': p, 'data': t})


# ---- threads ----
class Thread:
    """threading.Thread as a green thread."""
    _n = 0

    def __init__(self, group=None, target=None, name=None, args=(), kwargs=None, *, daemon=None, context=None):
        Thread._n += 1
        self.name = name or f'Thread-{Thread._n}'
        self._target = target
        self._args = args
        self._kwargs = kwargs or {}
        self.daemon = bool(daemon)
        self._task = None

    def run(self):
        if self._target:
            return self._target(*self._args, **self._kwargs)

    def start(self):
        if self._task:
            raise RuntimeError('threads can only be started once')

        async def body():
            r = self.run()
            if hasattr(r, '__await__'):
                await r

        def done(task, value):
            if task.exc is not None and not isinstance(task.exc, (SystemExit, KeyboardInterrupt)):
                sys.stderr.write(f'Exception in thread {self.name}:\n{format_exc(task.exc)}')
        self._task = Task(body(), cur, done)

    @blocking
    async def join(self, timeout=None):
        if self._task and not self._task.dead:
            if timeout is not None:
                wake_after(timeout * 1000, self._task.done)
            await self._task.done

    def is_alive(self):
        return bool(self._task) and not self._task.dead

    @property
    def ident(self):
        return id(self)


class Event:
    def __init__(self):
        self._w = Wait()

    def is_set(self):
        return self._w.done

    def set(self):
        self._w.set(True)

    def clear(self):
        if self._w.done:
            self._w = Wait()

    @blocking
    async def wait(self, timeout=None):
        if self._w.done:
            return True
        w = Wait()
        self._w.tasks.append(_Poke(w))
        if timeout is not None:
            wake_after(timeout * 1000, w, False)
        return bool(await w)


class _Poke:
    dead = False

    def __init__(self, w):
        self.w = w
        self.proc = cur
        self.coro = self
        self.throw = None
        self.waiting = None
        self.on_done = None
        self.exc = None
        self.done = Wait()

    def send(self, _):
        self.w.set(True)
        raise StopIteration(None)

    def close(self):
        pass


import threading  # noqa: E402
threading.Thread = Thread
threading.Event = Event


# ---- entry points called from JavaScript ----
def define(defs):
    import n2r_msgs
    changed = []
    for d in defs:
        # An unchanged type keeps its class: imported modules still use it.
        if types.get(d['full']) != d:
            changed.append(d['full'])
            types[d['full']] = d
        if d.get('builtin'):
            n2r_msgs.builtin.add(d['pkg'])
    n2r_msgs.forget(changed)


def write_files(files, gone):
    for p, t in files.items():
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with _open(p, 'w', encoding='utf-8') as f:
            f.write(t)
        linecache.cache.pop(p, None)
        if p in _dirty:
            _dirty[p] = t
    for p in gone:
        try:
            os.remove(p)
        except OSError:
            pass


def user_sources(paths, extra=()):
    out_ = list(extra)
    seen = set()
    for d in paths:
        if not d.startswith(('/home/', '/tmp')) or not os.path.isdir(d):
            continue
        for root, dirs, files in os.walk(d):
            dirs[:] = [x for x in dirs if x not in ('build', 'install', 'log', 'test') and not x.startswith('.')]
            for f in files:
                p = os.path.join(root, f)
                if f.endswith('.py') and p not in seen and len(seen) < 200:
                    seen.add(p)
                    with _open(p, encoding='utf-8', errors='replace') as h:
                        out_.append(h.read())
    return out_


def spawn(m):
    p = Process(m)
    procs[p.pid] = p
    prev = enter(p)
    try:
        path = m.get('path')
        if m.get('code') is not None:
            src, path = m['code'], '<string>'
        elif p.start:
            first, *more = p.start['attr'].split('.')
            src = f"import sys\nfrom {p.start['module']} import {first}\nif __name__ == '__main__':\n    sys.exit({'.'.join([first, *more])}())\n"
        else:
            with _open(path, encoding='utf-8') as f:
                src = f.read()
        p.paths = [os.path.dirname(path) if path != '<string>' else p.cwd] + p.paths
        p.names, p.classes = analyse(user_sources(p.paths, [src]))
        ns = {'__name__': '__main__', '__file__': path, '__builtins__': builtins}

        async def body():
            code = compile_user(src, path, main=True)
            r = eval(code, ns)
            if r is not None:
                await r

        def done(task, value):
            finish(p, exit_code(task.exc))
        p.main = Task(body(), p, done)
    finally:
        enter(prev)


async def repl():
    """The interactive prompt: python3 without a file."""
    import codeop
    ns = {'__name__': '__main__', '__builtins__': builtins}
    buf, past = [], []
    while True:
        try:
            line = await _input('... ' if buf else '>>> ')
        except EOFError:
            print()
            return
        except KeyboardInterrupt:
            sys.stderr.write('\nKeyboardInterrupt\n')
            buf = []
            continue
        if not buf and line.strip() in ('exit', 'quit', 'exit()', 'quit()'):
            return
        buf.append(line)
        src = '\n'.join(buf)
        try:
            if codeop.compile_command(src, '<stdin>', 'single') is None:
                continue
            buf = []
            cur.names, cur.classes = analyse(past + [src])
            tree = Rewrite(cur.names, cur.classes, True).visit(ast.parse(src + '\n', '<stdin>', 'single'))
            ast.fix_missing_locations(tree)
            r = eval(compile(tree, '<stdin>', 'single', flags=ast.PyCF_ALLOW_TOP_LEVEL_AWAIT, dont_inherit=True), ns)
            if r is not None:
                await r
            past.append(src)
        except SystemExit:
            return
        except BaseException as e:
            if type(e).__name__ == 'CancelledError':
                raise
            buf = []
            sys.stderr.write(format_exc(e))


def special(m):
    """Runs setup.py, a launch file or tests and returns plain data."""
    p = Process(m)
    p.names, p.classes = set(), set()
    prev = enter(p)
    try:
        import n2r_tools
        return getattr(n2r_tools, m['kind'])(m)
    except BaseException as e:
        return {'error': format_exc(e)}
    finally:
        p.alive = False
        enter(prev)


def signal(pid, sig):
    p = procs.get(pid)
    if not p:
        return
    prev = enter(p)
    try:
        for c in p.contexts:
            c._sigint()
    finally:
        enter(prev)
    if p.main and not p.main.dead:
        interrupt(p.main, KeyboardInterrupt() if sig == 'SIGINT' else SystemExit(143))


def dispatch(m, t):
    """Handles one message from the engine and returns the resulting operations."""
    global now_ms, now_at, out
    now_ms = t
    now_at = _real_perf()
    kind = m['t']
    if kind == 'wake':
        w = waits.pop(m['id'], None)
        if isinstance(w, tuple):
            w[0].set(w[1])
        elif w:
            w.set(m.get('value'))
    elif kind == 'spawn':
        spawn(m)
    elif kind == 'signal':
        signal(m['pid'], m['sig'])
    elif kind == 'define':
        define(m['defs'])
    elif kind == 'files':
        write_files(m['files'], m['gone'])
    elif kind == 'kill':
        p = procs.get(m['pid'])
        if p:
            finish(p, 137)
    elif kind == 'graph':
        p = procs.get(m['pid'])
        if p:
            p.graph = m['graph']
            w, p.graph_wait = p.graph_wait, Wait()
            w.set()
    else:
        p = procs.get(m['pid'])
        if p:
            prev = enter(p)
            try:
                e = p.entities.get(m['e'])
                if e is not None:
                    e._on(kind, m)
            finally:
                enter(prev)
    run_ready()
    if _dirty:
        sync_files()
    r, out = out, []
    return r


sys.stdout = Stream(False)
sys.stderr = Stream(True)
#=== n2r_msgs.py
"""Message, service and action classes, built from interface definitions."""
import array
import math
import re

import n2r_rt as rt

builtin = set()
_cache = {}
INT = {'char': (0, 255), 'int8': (-128, 127), 'uint8': (0, 255), 'int16': (-32768, 32767), 'uint16': (0, 65535), 'int32': (-2147483648, 2147483647), 'uint32': (0, 4294967295), 'int64': (-9223372036854775808, 9223372036854775807), 'uint64': (0, 18446744073709551615)}
FLOAT = {'float32', 'float64'}
CODE = {'float32': 'f', 'float64': 'd', 'int8': 'b', 'uint8': 'B', 'int16': 'h', 'uint16': 'H', 'int32': 'i', 'uint32': 'I', 'int64': 'q', 'uint64': 'Q', 'char': 'B'}


def forget(names):
    for n in names:
        _cache.pop(n, None)


def prim(t):
    return t in INT or t in FLOAT or t in ('bool', 'byte', 'string', 'wstring')


def zero(t):
    return 0.0 if t in FLOAT else 0 if t in INT else b'\x00' if t == 'byte' else False if t == 'bool' else '' if t in ('string', 'wstring') else get(t)()


def default(f):
    t = f['type']
    if f.get('arr'):
        if f['arr']['fixed']:
            v = [zero(t) for _ in range(f['arr']['n'])]
            return array.array(CODE[t], v) if t in CODE else v
        return array.array(CODE[t]) if t in CODE else []
    d = f.get('def')
    if d is None:
        return zero(t)
    return float(d) if t in FLOAT else bytes([int(d)]) if t == 'byte' else d


def check(f, v):
    n, t = f['name'], f['type']
    if f.get('arr'):
        a = f['arr']
        seq = hasattr(v, '__iter__') and not isinstance(v, (str, bytes, dict))
        kind = 'float' if t in FLOAT else 'int' if t in INT else 'bytes' if t == 'byte' else 'bool' if t == 'bool' else 'str' if prim(t) else get(t).__name__
        if a['fixed']:
            assert seq and len(v) == a['n'], f"The '{n}' field must be a set or sequence with length {a['n']} and each value of type '{kind}'"
        assert seq and (not a.get('bound') or len(v) <= a['n']), f"The '{n}' field must be a set or sequence and each value of type '{kind}'"
        if isinstance(v, array.array) and v.typecode == CODE.get(t):
            return v
        item = {'name': n, 'type': t}
        v = v.tolist() if hasattr(v, 'tolist') else list(v)
        for x in v:
            if not one_ok(t, x):
                raise AssertionError(f"The '{n}' field must be a set or sequence and each value of type '{kind}'")
        return array.array(CODE[t], v) if t in CODE else v
    if t in FLOAT:
        assert isinstance(v, float), f"The '{n}' field must be of type 'float'"
        if t == 'float32':
            assert not (abs(v) > 3.402823466e+38) or math.isinf(v), f"The '{n}' field must be a float in [-3.402823466e+38, 3.402823466e+38]"
    elif t in INT:
        assert isinstance(v, int), f"The '{n}' field must be of type 'int'"
        lo, hi = INT[t]
        assert lo <= v <= hi, f"The '{n}' field must be {'an unsigned' if lo == 0 else 'an'} integer in [{lo}, {hi}]"
    elif t == 'byte':
        assert isinstance(v, (bytes, bytearray)) and len(v) == 1, f"The '{n}' field must be of type 'bytes' or 'ByteString'"
    elif t == 'bool':
        assert isinstance(v, bool), f"The '{n}' field must be of type 'bool'"
    elif t in ('string', 'wstring'):
        assert isinstance(v, str), f"The '{n}' field must be of type 'str'"
    else:
        c = get(t)
        assert isinstance(v, c), f"The '{n}' field must be a sub message of type '{c.__name__}'"
    return v


def fit(f, v):
    """What a message does since Iron when it does not check: it takes almost
    anything. The mistake shows only when the message is sent."""
    if not f.get('arr'):
        return v
    t = f['type']
    if t in CODE:
        return v if isinstance(v, array.array) else array.array(CODE[t], v)
    return v if isinstance(v, list) else list(v)


def snake(name):
    return re.sub('([a-z0-9])([A-Z])', r'\1_\2', re.sub('(.)([A-Z][a-z]+)', r'\1_\2', name)).lower()


def abort(m, i, test):
    pkg, kind, name = m._type.split('/')
    low = snake(name)
    file = re.sub('_(request|response|goal|result|feedback|event)$', '', low) if kind != 'msg' else low
    raise rt.Abort(f"./.obj-x86_64-linux-gnu/rosidl_generator_py/{pkg}/{kind}/_{file}_s.c:{76 + 9 * i}: {pkg}__{kind}__{low}__convert_from_py: Assertion `{test}' failed.")


WRAP = {'int8': 8, 'uint8': 8, 'char': 8, 'int16': 16, 'uint16': 16, 'int32': 32, 'uint32': 32, 'int64': 64, 'uint64': 64}


def solid(m, i, t, x, item):
    """One value on its way into C, with the same test as in the generated code."""
    if t in FLOAT:
        return x if isinstance(x, float) else abort(m, i, f'PyFloat_Check({item})')
    if t in INT:
        if not isinstance(x, int):
            abort(m, i, f'PyLong_Check({item})')
        lo, hi = INT[t]
        return x if lo <= x <= hi else (x - lo) % (1 << WRAP[t]) + lo
    if t == 'bool':
        return x if isinstance(x, bool) else abort(m, i, f'PyBool_Check({item})')
    if t == 'byte':
        return x[0] if isinstance(x, (bytes, bytearray)) else abort(m, i, f'PyBytes_Check({item})')
    if t in ('string', 'wstring'):
        return x if isinstance(x, str) else abort(m, i, f'PyUnicode_Check({item})')
    if not isinstance(x, get(t)):
        pkg, kind, name = t.split('/')
        mod = f'{pkg}.{kind}._{snake(name)}'
        inner = get(t).__new__(get(t))
        abort(inner, -5, f'strncmp("{mod}", (char *)PyUnicode_1BYTE_DATA(module_attr), {len(mod)}) == 0')
    return to_wire(x)


def one_ok(t, x):
    return isinstance(x, float) if t in FLOAT else isinstance(x, int) if t in INT else isinstance(x, bytes) if t == 'byte' else isinstance(x, bool) if t == 'bool' else isinstance(x, str) if prim(t) else isinstance(x, get(t))


class Message:
    __slots__ = ()

    def __setattr__(self, k, v):
        f = self._by.get(k)
        object.__setattr__(self, k, (check if self._check_fields else fit)(f, v) if f else v)

    def __repr__(self):
        return f"{self._pyname}({', '.join(f'{n}={getattr(self, n)!r}' for n in self._by)})"

    def __eq__(self, o):
        return type(self) is type(o) and all(getattr(self, n) == getattr(o, n) for n in self._by)

    __hash__ = None

    @classmethod
    def get_fields_and_field_types(cls):
        return {f['name']: f['type'].replace('/msg/', '/').replace('float64', 'double').replace('float32', 'float') for f in cls._fields}


def _init(name, by):
    # Written per class, so that Python names the right one in its own errors.
    def __init__(self, *, check_fields=None, **kwargs):
        on = rt.cur.env.get('ROS_PYTHON_CHECK_FIELDS') == '1' if check_fields is None else check_fields
        put = object.__setattr__
        put(self, '_check_fields', on)
        for k in kwargs:
            if k not in by:
                raise TypeError(f"{name}.__init__() got an unexpected keyword argument '{k}'")
        for n, f in by.items():
            v = kwargs.get(n)
            put(self, n, default(f) if v is None else (check if on else fit)(f, v))
    __init__.__qualname__ = f'{name}.__init__'
    return __init__


def get(full):
    c = _cache.get(full)
    if c is None:
        d = rt.types[full]
        if d['kind'] == 'msg' or d.get('part'):
            c = make(full, d)
        else:
            c = type(d['name'], (), {p: make(f'{full}_{p}', rt.types[f'{full}_{p}']) for p in (('Request', 'Response') if d['kind'] == 'srv' else ('Goal', 'Result', 'Feedback'))})
            c._type = full
            c._kind = d['kind']
            c.__module__ = f"{d['pkg']}.{d['kind']}"
        _cache[full] = c
    return c


def make(full, d):
    names = [f['name'] for f in d['fields']] + ['_check_fields']
    by = {f['name']: f for f in d['fields']}
    ns = {'__slots__': names, '__init__': _init(d['name'], by), '_fields': d['fields'], '_by': by, '_type': full, '_kind': 'msg',
          '_pyname': f"{d['pkg']}.{d['kind']}.{d['name']}", '__module__': f"{d['pkg']}.{d['kind']}"}
    for k in d.get('consts', []):
        ns[k['name']] = float(k['value']) if k['type'] in FLOAT else bytes([int(k['value'])]) if k['type'] == 'byte' else k['value']
    return type(d['name'], (Message,), ns)


def to_wire(m):
    r = {}
    for i, f in enumerate(m._fields):
        v = getattr(m, f['name'])
        t = f['type']
        r[f['name']] = list(v) if isinstance(v, array.array) else [solid(m, i, t, x, 'item') for x in v] if f.get('arr') else solid(m, i, t, v, 'field')
    return r


def from_wire(full, d):
    c = get(full)
    m = c.__new__(c)
    put = object.__setattr__
    put(m, '_check_fields', False)
    for f in c._fields:
        n, t = f['name'], f['type']
        v = d.get(n)
        if v is None:
            v = default(f)
        elif f.get('arr'):
            if t in FLOAT:
                v = array.array(CODE[t], [float(x) for x in v])
            elif t in CODE:
                v = array.array(CODE[t], [int(x) for x in v])
            else:
                v = [bytes([int(x)]) for x in v] if t == 'byte' else list(v) if prim(t) else [from_wire(t, x) for x in v]
        elif t in FLOAT:
            v = float(v)
        elif t in INT:
            v = int(v)
        elif t == 'byte':
            v = bytes([int(v)])
        elif not prim(t):
            v = from_wire(t, v)
        put(m, n, v)
    return m
#=== rclpy/__init__.py
"""rclpy for the lab: the public API of the ROS 2 Python client library."""
import n2r_rt as _rt

from rclpy.exceptions import NotInitializedException
from rclpy.executors import ExternalShutdownException, SingleThreadedExecutor
from rclpy.context import Context, get_default_context


class InitContextManager:
    def __init__(self, context):
        self.context = context

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        try_shutdown()
        return False


def init(*, args=None, context=None, domain_id=None, signal_handler_options=None):
    ctx = context or get_default_context()
    if ctx.ok():
        raise RuntimeError('Context.init() must only be called once')
    ctx._start()
    return InitContextManager(ctx)


def ok(*, context=None):
    return (context or get_default_context()).ok()


def shutdown(*, context=None, uninstall_handlers=None):
    ctx = context or get_default_context()
    if not ctx._started:
        raise NotInitializedException('rcl_shutdown already called on the given context' if ctx._stopped else 'rclpy.init() has not been called')
    if not ctx.ok():
        raise RuntimeError('failed to shutdown: rcl_shutdown already called on the given context')
    ctx.shutdown()


def try_shutdown(*, context=None, uninstall_handlers=None):
    ctx = context or get_default_context()
    if ctx.ok():
        ctx.shutdown()


def create_node(node_name, *, context=None, cli_args=None, namespace=None, **kw):
    from rclpy.node import Node
    return Node(node_name, context=context, cli_args=cli_args, namespace=namespace, **kw)


def get_global_executor():
    if _rt.cur.executor is None:
        _rt.cur.executor = SingleThreadedExecutor()
    return _rt.cur.executor


def _running():
    if not get_default_context()._started:
        raise NotInitializedException('rclpy.init() has not been called', get_default_context())


@_rt.blocking
async def spin(node, executor=None):
    _running()
    ex = executor or get_global_executor()
    try:
        ex.add_node(node)
        while ex.context.ok():
            await ex.spin_once()
    finally:
        ex.remove_node(node)


@_rt.blocking
async def spin_once(node, *, executor=None, timeout_sec=None):
    _running()
    ex = executor or get_global_executor()
    try:
        ex.add_node(node)
        await ex.spin_once(timeout_sec=timeout_sec)
    finally:
        ex.remove_node(node)


@_rt.blocking
async def spin_until_future_complete(node, future, executor=None, timeout_sec=None):
    _running()
    ex = executor or get_global_executor()
    try:
        ex.add_node(node)
        await ex.spin_until_future_complete(future, timeout_sec)
    finally:
        ex.remove_node(node)


from rclpy import logging  # noqa: E402,F401
from rclpy.logging import get_logger  # noqa: E402,F401
#=== rclpy/exceptions.py
class NotInitializedException(Exception):
    def __init__(self, *args):
        super().__init__(*args)


class InvalidNodeNameException(Exception):
    pass


class InvalidTopicNameException(Exception):
    pass


class ParameterException(Exception):
    pass


class ParameterNotDeclaredException(ParameterException):
    def __init__(self, parameters):
        super().__init__(f"Tried to access undeclared parameter(s): {parameters if isinstance(parameters, str) else ', '.join(parameters)}")


class ParameterAlreadyDeclaredException(ParameterException):
    def __init__(self, parameters):
        super().__init__(f"Parameter(s) already declared: {parameters if isinstance(parameters, str) else ', '.join(parameters)}")


class InvalidParameterTypeException(ParameterException):
    def __init__(self, desired, expected):
        super().__init__(f"Trying to set parameter '{desired.name}' to '{desired.value}' of type '{desired.type_.name}', expecting type '{expected}': {desired.name}")


class InvalidParameterValueException(ParameterException):
    def __init__(self, parameter, value, reason):
        super().__init__(f"Invalid parameter value ({value}) for parameter '{parameter}'. Reason: {reason}")


class InvalidHandle(Exception):
    pass


class ROSInterruptException(Exception):
    pass
#=== rclpy/context.py
import n2r_rt as _rt


class Context:
    def __init__(self):
        self._started = False
        self._stopped = False
        self._hooks = []
        self._execs = []

    def _start(self):
        self._started = True
        self._stopped = False
        _rt.cur.contexts.append(self)

    def ok(self):
        return self._started and not self._stopped

    def shutdown(self):
        self._stopped = True
        for h in self._hooks:
            h()
        for e in self._execs:
            e._notify()

    def try_shutdown(self):
        if self.ok():
            self.shutdown()

    def on_shutdown(self, fn):
        self._hooks.append(fn)

    def _sigint(self):
        self.try_shutdown()

    def __enter__(self):
        return self

    def __exit__(self, *e):
        self.try_shutdown()


def get_default_context(*, shutting_down=False):
    p = _rt.cur
    if not hasattr(p, 'context'):
        p.context = Context()
    return p.context
#=== rclpy/task.py
import n2r_rt as _rt


class Future:
    def __init__(self, *, executor=None):
        self._w = _rt.Wait()
        self._cbs = []
        self._cancelled = False
        self._executor = executor

    def __await__(self):
        while not self._w.done:
            yield self._w
        return self.result()

    def done(self):
        return self._w.done

    def cancelled(self):
        return self._cancelled

    def cancel(self):
        if not self._w.done:
            self._cancelled = True
            self._finish()

    def result(self):
        if self._w.exc:
            raise self._w.exc
        return self._w.value

    def exception(self):
        return self._w.exc

    def set_result(self, r):
        self._w.value = r
        self._finish()

    def set_exception(self, e):
        self._w.exc = e
        self._finish()

    def _finish(self):
        self._w.done = True
        _rt.ready.extend(self._w.tasks)
        self._w.tasks.clear()
        cbs, self._cbs = self._cbs, []
        for c in cbs:
            self._call(c)
        if self._executor:
            self._executor._notify()

    def _call(self, c):
        r = c(self)
        if hasattr(r, '__await__'):
            _rt.Task(_wrap(r), _rt.cur)

    def add_done_callback(self, cb):
        if self._w.done:
            self._call(cb)
        else:
            self._cbs.append(cb)


async def _wrap(r):
    return await r
#=== rclpy/callback_groups.py
class CallbackGroup:
    def __init__(self):
        self.entities = set()
        self.running = 0

    def add_entity(self, e):
        self.entities.add(e)

    def has_entity(self, e):
        return e in self.entities

    def can_execute(self, e=None):
        raise NotImplementedError()

    def beginning_execution(self, e=None):
        self.running += 1
        return True

    def ending_execution(self, e=None):
        self.running -= 1


class MutuallyExclusiveCallbackGroup(CallbackGroup):
    def can_execute(self, e=None):
        return self.running == 0


class ReentrantCallbackGroup(CallbackGroup):
    def can_execute(self, e=None):
        return True
#=== rclpy/executors.py
"""Executors. A callback that blocks here blocks its executor thread, exactly
as in rclpy, so the usual deadlocks can be met and understood."""
import n2r_rt as _rt


class ExternalShutdownException(Exception):
    def __init__(self, *a):
        super().__init__('Context has been shutdown' if not a else a[0])


class ShutdownException(Exception):
    pass


class TimeoutException(Exception):
    pass


class ConditionReachedException(Exception):
    pass


class Executor:
    threads = 1

    def __init__(self, *, context=None):
        from rclpy.context import get_default_context
        self.context = context or get_default_context()
        self.context._execs.append(self)
        self._nodes = []
        self._wake = None
        self._stop = False
        self._error = None
        self._turn = 0

    # ---- nodes ----
    def add_node(self, node):
        if node not in self._nodes:
            self._nodes.append(node)
            node.executor = self
            self._notify()
            return True
        return False

    def remove_node(self, node):
        if node in self._nodes:
            self._nodes.remove(node)
            node.executor = None

    def get_nodes(self):
        return list(self._nodes)

    def wake(self):
        self._notify()

    def shutdown(self, timeout_sec=None):
        self._stop = True
        self._notify()
        return True

    def create_task(self, fn, *args, **kw):
        from rclpy.task import Future
        fut = Future(executor=self)

        async def body():
            r = fn(*args, **kw) if callable(fn) else fn
            return await r if hasattr(r, '__await__') else r

        def done(task, v):
            if task.exc is not None:
                fut.set_exception(task.exc)
            else:
                fut.set_result(v)
        _rt.Task(body(), _rt.cur, done)
        return fut

    def _notify(self):
        if self._wake:
            w, self._wake = self._wake, None
            w.set('event')

    # ---- picking work ----
    def _pick(self):
        for node in list(self._nodes):
            for kind in ('timer', 'sub', 'client', 'service', 'action'):
                for e in node._entities[kind]:
                    if e._ready() and e.callback_group.can_execute(e):
                        return e
        return None

    async def _next(self, timeout, stop=None):
        deadline = None if timeout is None or timeout < 0 else _rt.clock_ms() + timeout * 1000
        asked = False
        while True:
            if self._error:
                e, self._error = self._error, None
                raise e
            if stop is not None and stop():
                return None
            e = self._pick() if self._free() else None
            if e is not None:
                return e
            if self._stop:
                return None
            if not self.context.ok():
                raise ExternalShutdownException()
            if deadline is not None and _rt.clock_ms() >= deadline - 1e-6:
                return None
            self._wake = w = _rt.Wait()
            if deadline is not None:
                if timeout == 0:
                    return None
                if not asked or asked.done:
                    asked = w
                _rt.wake_after(deadline - _rt.clock_ms(), w)
            await w

    def _free(self):
        return True

    # ---- running callbacks ----
    def _claim(self, e):
        """Takes the work off its queue and marks its callback group busy."""
        e.callback_group.beginning_execution(e)
        return e._take()

    async def _run(self, e, call=None):
        """Runs one callback on this thread. User coroutines may suspend and
        let the executor go on; blocking calls do not."""
        g = e.callback_group
        call = call or self._claim(e)
        user = None
        try:
            _rt.post('cb', e=e._id, code=e._where())
            r = call()
            if hasattr(r, '__await__'):
                if _rt.is_blocking(r):
                    r = await r
                else:
                    user = r
            if user is None:
                e._complete(r)
        finally:
            if user is None:
                g.ending_execution(e)
        if user is not None:
            async def rest():
                e._complete(await user)

            def done(task, v):
                g.ending_execution(e)
                if task.exc is not None:
                    self._error = task.exc
                self._notify()
            _rt.Task(rest(), _rt.cur, done)

    @_rt.blocking
    async def spin_once(self, timeout_sec=None):
        e = await self._next(timeout_sec)
        if e is not None:
            await self._run(e)

    @_rt.blocking
    async def spin_once_until_future_complete(self, future, timeout_sec=None):
        future.add_done_callback(lambda f: self._notify())
        e = await self._next(timeout_sec, future.done)
        if e is not None:
            await self._run(e)

    @_rt.blocking
    async def spin(self):
        while self.context.ok() and not self._stop:
            await self.spin_once()

    @_rt.blocking
    async def spin_until_future_complete(self, future, timeout_sec=None):
        if timeout_sec is None or timeout_sec < 0:
            while self.context.ok() and not future.done() and not self._stop:
                await self.spin_once_until_future_complete(future, timeout_sec)
            return
        end = _rt.clock_ms() + timeout_sec * 1000
        while self.context.ok() and not future.done() and not self._stop:
            left = (end - _rt.clock_ms()) / 1000
            if left <= 0:
                return
            await self.spin_once_until_future_complete(future, left)


class SingleThreadedExecutor(Executor):
    pass


class MultiThreadedExecutor(Executor):
    def __init__(self, num_threads=None, *, context=None):
        super().__init__(context=context)
        self.threads = num_threads or 4
        self._busy = 0

    def _free(self):
        return self._busy < self.threads

    @_rt.blocking
    async def spin_once(self, timeout_sec=None):
        e = await self._next(timeout_sec)
        if e is not None:
            self._start(e)

    @_rt.blocking
    async def spin_once_until_future_complete(self, future, timeout_sec=None):
        future.add_done_callback(lambda f: self._notify())
        e = await self._next(timeout_sec, future.done)
        if e is not None:
            self._start(e)

    def _start(self, e):
        self._busy += 1

        def done(task, v):
            self._busy -= 1
            if task.exc is not None:
                self._error = task.exc
            self._notify()
        _rt.Task(self._run(e, self._claim(e)), _rt.cur, done)


class EventsExecutor(SingleThreadedExecutor):
    pass
#=== rclpy/experimental/__init__.py
from rclpy.executors import EventsExecutor  # noqa: F401
#=== rclpy/experimental/events_executor.py
from rclpy.executors import EventsExecutor  # noqa: F401
#=== rclpy/qos.py
from enum import IntEnum

from rclpy.duration import Duration, Infinite


class _Policy(IntEnum):
    pass


class ReliabilityPolicy(_Policy):
    SYSTEM_DEFAULT = 0
    RELIABLE = 1
    BEST_EFFORT = 2
    UNKNOWN = 3


class DurabilityPolicy(_Policy):
    SYSTEM_DEFAULT = 0
    TRANSIENT_LOCAL = 1
    VOLATILE = 2
    UNKNOWN = 3


class HistoryPolicy(_Policy):
    SYSTEM_DEFAULT = 0
    KEEP_LAST = 1
    KEEP_ALL = 2
    UNKNOWN = 3


class LivelinessPolicy(_Policy):
    SYSTEM_DEFAULT = 0
    AUTOMATIC = 1
    MANUAL_BY_TOPIC = 3
    UNKNOWN = 4


QoSReliabilityPolicy = ReliabilityPolicy
QoSDurabilityPolicy = DurabilityPolicy
QoSHistoryPolicy = HistoryPolicy
QoSLivelinessPolicy = LivelinessPolicy


class QoSProfile:
    def __init__(self, *, history=None, depth=None, reliability=None, durability=None, lifespan=None, deadline=None, liveliness=None, liveliness_lease_duration=None, avoid_ros_namespace_conventions=False):
        if history is None and depth is None:
            raise InvalidQoSProfileException('History and/or depth settings are required.')
        self.history = HistoryPolicy(history) if history is not None else HistoryPolicy.KEEP_LAST
        if self.history == HistoryPolicy.KEEP_LAST and depth is None:
            raise InvalidQoSProfileException('History set to KEEP_LAST without a depth setting.')
        self.depth = depth or 0
        self.reliability = ReliabilityPolicy(reliability) if reliability is not None else ReliabilityPolicy.RELIABLE
        self.durability = DurabilityPolicy(durability) if durability is not None else DurabilityPolicy.VOLATILE
        self.lifespan = lifespan or Duration()
        self.deadline = deadline or Duration()
        self.liveliness = LivelinessPolicy(liveliness) if liveliness is not None else LivelinessPolicy.AUTOMATIC
        self.liveliness_lease_duration = liveliness_lease_duration or Duration()

    def _wire(self):
        inf = lambda d: None if d is Infinite or d.nanoseconds == 0 else d.nanoseconds / 1e6  # noqa: E731
        q = {'reliability': 'best_effort' if self.reliability == ReliabilityPolicy.BEST_EFFORT else 'reliable',
             'durability': 'transient_local' if self.durability == DurabilityPolicy.TRANSIENT_LOCAL else 'volatile',
             'history': 'keep_all' if self.history == HistoryPolicy.KEEP_ALL else 'keep_last', 'depth': self.depth}
        if inf(self.deadline) is not None:
            q['deadline'] = inf(self.deadline)
        return q

    def __repr__(self):
        return f'QoSProfile(history={self.history.name}, depth={self.depth}, reliability={self.reliability.name}, durability={self.durability.name})'


class InvalidQoSProfileException(Exception):
    def __init__(self, *args):
        super().__init__('Invalid QoSProfile', *args)


qos_profile_system_default = QoSProfile(depth=10)
qos_profile_default = QoSProfile(depth=10)
qos_profile_sensor_data = QoSProfile(depth=5, reliability=ReliabilityPolicy.BEST_EFFORT)
qos_profile_services_default = QoSProfile(depth=10)
qos_profile_parameters = QoSProfile(depth=1000)
qos_profile_parameter_events = QoSProfile(depth=1000)
qos_profile_action_status_default = QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL)
qos_profile_best_available = QoSProfile(depth=10)


def get(q):
    if isinstance(q, bool) or not isinstance(q, (int, QoSProfile)):
        raise TypeError(f'Expected QoSProfile or int, but received {type(q)!r}')
    if isinstance(q, int):
        if q < 0:
            raise ValueError('History depth must be greater than or equal to zero')
        return QoSProfile(depth=q)
    return q
#=== rclpy/duration.py
S = 1000000000


class Duration:
    def __init__(self, *, seconds=0, nanoseconds=0):
        self._ns = int(round(seconds * S)) + int(nanoseconds)

    @property
    def nanoseconds(self):
        return self._ns

    def to_msg(self):
        from builtin_interfaces.msg import Duration as M
        sec, ns = divmod(self._ns, S)
        return M(sec=sec, nanosec=ns)

    @classmethod
    def from_msg(cls, m):
        return cls(seconds=m.sec, nanoseconds=m.nanosec)

    def __repr__(self):
        return f'Duration(nanoseconds={self._ns})'

    def __eq__(self, o):
        return isinstance(o, Duration) and self._ns == o._ns

    def __lt__(self, o):
        return self._ns < _ns(o)

    def __le__(self, o):
        return self._ns <= _ns(o)

    def __gt__(self, o):
        return self._ns > _ns(o)

    def __ge__(self, o):
        return self._ns >= _ns(o)

    def __add__(self, o):
        return Duration(nanoseconds=self._ns + _ns(o))

    def __sub__(self, o):
        return Duration(nanoseconds=self._ns - _ns(o))

    def __mul__(self, k):
        return Duration(nanoseconds=self._ns * k)

    __hash__ = None


def _ns(o):
    if not isinstance(o, Duration):
        raise TypeError(f"Can't compare duration with {type(o).__name__}")
    return o._ns


Infinite = Duration(nanoseconds=9223372036854775807)
#=== rclpy/time.py
from rclpy.clock_type import ClockType
from rclpy.duration import S, Duration


class Time:
    def __init__(self, *, seconds=0, nanoseconds=0, clock_type=ClockType.SYSTEM_TIME):
        if seconds < 0 or nanoseconds < 0:
            raise ValueError('Seconds and nanoseconds values must not be negative')
        self._ns = int(round(seconds * S)) + int(nanoseconds)
        self.clock_type = clock_type

    @property
    def nanoseconds(self):
        return self._ns

    def seconds_nanoseconds(self):
        return divmod(self._ns, S)

    def to_msg(self):
        from builtin_interfaces.msg import Time as M
        sec, ns = divmod(self._ns, S)
        return M(sec=sec, nanosec=ns)

    @classmethod
    def from_msg(cls, m, clock_type=ClockType.ROS_TIME):
        return cls(seconds=m.sec, nanoseconds=m.nanosec, clock_type=clock_type)

    def __repr__(self):
        return f'Time(nanoseconds={self._ns}, clock_type={self.clock_type.name})'

    def __sub__(self, o):
        if isinstance(o, Time):
            self._same(o)
            return Duration(nanoseconds=self._ns - o._ns)
        if isinstance(o, Duration):
            return Time(nanoseconds=self._ns - o.nanoseconds, clock_type=self.clock_type)
        return NotImplemented

    def __add__(self, o):
        if isinstance(o, Duration):
            return Time(nanoseconds=self._ns + o.nanoseconds, clock_type=self.clock_type)
        return NotImplemented

    def _same(self, o):
        if self.clock_type != o.clock_type:
            raise TypeError("Can't subtract times with different clock types")

    def _cmp(self, o):
        if not isinstance(o, Time):
            raise TypeError(f"Can't compare time with {type(o).__name__}")
        if self.clock_type != o.clock_type:
            raise TypeError("Can't compare times with different clock types")
        return self._ns - o._ns

    def __eq__(self, o):
        return isinstance(o, Time) and self._cmp(o) == 0

    def __lt__(self, o):
        return self._cmp(o) < 0

    def __le__(self, o):
        return self._cmp(o) <= 0

    def __gt__(self, o):
        return self._cmp(o) > 0

    def __ge__(self, o):
        return self._cmp(o) >= 0

    __hash__ = None
#=== rclpy/clock_type.py
from enum import IntEnum


class ClockType(IntEnum):
    ROS_TIME = 1
    SYSTEM_TIME = 2
    STEADY_TIME = 3
#=== rclpy/clock.py
import n2r_rt as _rt

from rclpy.clock_type import ClockType
from rclpy.time import Time


class Clock:
    def __init__(self, *, clock_type=ClockType.SYSTEM_TIME):
        self.clock_type = clock_type
        self._sim = None
        self.ros_time_is_active = False

    def now(self):
        if self.ros_time_is_active:
            return Time(nanoseconds=self._sim or 0, clock_type=self.clock_type)
        return Time(nanoseconds=int(_rt.clock_ms() * 1e6), clock_type=self.clock_type)

    @_rt.blocking
    async def sleep_for(self, duration, context=None):
        await _rt.sleep_ms(duration.nanoseconds / 1e6)
        return True

    @_rt.blocking
    async def sleep_until(self, until, context=None):
        await _rt.sleep_ms(max(0, (until - self.now()).nanoseconds / 1e6))
        return True


class ROSClock(Clock):
    def __init__(self):
        super().__init__(clock_type=ClockType.ROS_TIME)
#=== rclpy/logging.py
from enum import IntEnum

import n2r_rt as _rt


class LoggingSeverity(IntEnum):
    UNSET = 0
    DEBUG = 10
    INFO = 20
    WARN = 30
    ERROR = 40
    FATAL = 50


class RcutilsLogger:
    def __init__(self, name='', nid=None):
        self.name = name
        self._nid = nid
        self._level = None
        self._last = {}

    def get_child(self, name):
        return RcutilsLogger(f'{self.name}.{name}' if self.name else name, self._nid)

    def get_effective_level(self):
        return LoggingSeverity(self._level if self._level is not None else _rt.cur.rosargs.get('level') or 20)

    def set_level(self, level):
        self._level = int(level)

    def is_enabled_for(self, s):
        return s >= self.get_effective_level()

    def log(self, message, severity, throttle_duration_sec=None, throttle_time_source_type=None, skip_first=False, once=False, **kw):
        if severity < self.get_effective_level():
            return False
        if once or skip_first or throttle_duration_sec is not None:
            import sys
            f = sys._getframe(1)
            if f.f_code.co_filename.startswith(_rt.HOME):
                f = f.f_back
            key = (f.f_code.co_filename, f.f_lineno)
            seen = self._last.get(key)
            t = _rt.clock_ms()
            if seen is None:
                self._last[key] = t
                if skip_first:
                    return False
            elif once:
                return False
            elif throttle_duration_sec is not None:
                if t - seen < throttle_duration_sec * 1000:
                    return False
                self._last[key] = t
        _rt.post('log', n=self._nid, name=self.name, level=LoggingSeverity(severity).name.lower(), text=str(message))
        return True

    def debug(self, message, **kw):
        return self.log(message, LoggingSeverity.DEBUG, **kw)

    def info(self, message, **kw):
        return self.log(message, LoggingSeverity.INFO, **kw)

    def warning(self, message, **kw):
        return self.log(message, LoggingSeverity.WARN, **kw)

    warn = warning

    def error(self, message, **kw):
        return self.log(message, LoggingSeverity.ERROR, **kw)

    def fatal(self, message, **kw):
        return self.log(message, LoggingSeverity.FATAL, **kw)


def get_logger(name):
    return RcutilsLogger(name)


def set_logger_level(name, level, detailed_error=False):
    for n in _rt.cur.nodes.values():
        if n.get_logger().name == name:
            n.get_logger().set_level(level)
#=== rclpy/parameter.py
import array
from enum import Enum


class Parameter:
    class Type(Enum):
        NOT_SET = 0
        BOOL = 1
        INTEGER = 2
        DOUBLE = 3
        STRING = 4
        BYTE_ARRAY = 5
        BOOL_ARRAY = 6
        INTEGER_ARRAY = 7
        DOUBLE_ARRAY = 8
        STRING_ARRAY = 9

        @classmethod
        def from_parameter_value(cls, v):
            if v is None:
                return cls.NOT_SET
            if isinstance(v, bool):
                return cls.BOOL
            if isinstance(v, int):
                return cls.INTEGER
            if isinstance(v, float):
                return cls.DOUBLE
            if isinstance(v, str):
                return cls.STRING
            if isinstance(v, (list, tuple, array.array)):
                if all(isinstance(x, bool) for x in v) and len(v):
                    return cls.BOOL_ARRAY
                if all(isinstance(x, int) for x in v) and len(v):
                    return cls.INTEGER_ARRAY
                if all(isinstance(x, float) for x in v) and len(v):
                    return cls.DOUBLE_ARRAY
                if all(isinstance(x, str) for x in v):
                    return cls.STRING_ARRAY
                raise TypeError('The given value is not a list of one of the allowed types')
            raise TypeError(f"The given value is not one of the allowed types '{v}'.")

    def __init__(self, name, type_=None, value=None):
        self._name = name
        self._type = type_ or Parameter.Type.from_parameter_value(value)
        self._value = value

    name = property(lambda s: s._name)
    type_ = property(lambda s: s._type)
    value = property(lambda s: s._value)

    def get_parameter_value(self):
        from rcl_interfaces.msg import ParameterValue
        v = ParameterValue(type=self._type.value)
        field = {1: 'bool_value', 2: 'integer_value', 3: 'double_value', 4: 'string_value', 6: 'bool_array_value', 7: 'integer_array_value', 8: 'double_array_value', 9: 'string_array_value'}.get(self._type.value)
        if field:
            setattr(v, field, list(self._value) if self._type.value > 5 else self._value)
        return v

    def to_parameter_msg(self):
        from rcl_interfaces.msg import Parameter as M
        return M(name=self._name, value=self.get_parameter_value())

    @classmethod
    def from_parameter_msg(cls, m):
        return cls(m.name, cls.Type(m.value.type), parameter_value_to_python(m.value))

    def __repr__(self):
        return f"<rclpy.parameter.Parameter object name='{self._name}' type={self._type.name} value={self._value!r}>"


def parameter_value_to_python(v):
    return {0: None, 1: v.bool_value, 2: v.integer_value, 3: v.double_value, 4: v.string_value, 5: list(v.byte_array_value), 6: list(v.bool_array_value), 7: list(v.integer_array_value), 8: list(v.double_array_value), 9: list(v.string_array_value)}[v.type]
#=== rclpy/node.py
import collections
import inspect
import re

import n2r_msgs as _msgs
import n2r_rt as _rt

from rclpy.callback_groups import MutuallyExclusiveCallbackGroup
from rclpy.clock import Clock, ROSClock
from rclpy.context import get_default_context
from rclpy.exceptions import (InvalidNodeNameException, InvalidParameterTypeException, InvalidParameterValueException, InvalidTopicNameException,
                              NotInitializedException, ParameterAlreadyDeclaredException, ParameterNotDeclaredException)
from rclpy.logging import RcutilsLogger
from rclpy.parameter import Parameter, parameter_value_to_python
from rclpy.qos import get as _qos
from rclpy.task import Future


def _lines(fn):
    """Where a callback lives in the learner's file, for the editor."""
    f = getattr(fn, 'func', fn)
    f = getattr(f, '__func__', f)
    c = getattr(f, '__code__', None)
    if c is None or c.co_filename.startswith(_rt.HOME):
        return None
    last = max((x[2] or 0 for x in c.co_lines()), default=c.co_firstlineno)
    return [c.co_filename, c.co_firstlineno, last]


class Entity:
    kind = ''

    def __init__(self, node, group):
        self._id = _rt.new_id()
        self.node = node
        self.callback_group = group or node.default_callback_group
        self.callback_group.add_entity(self)
        self._proc = _rt.cur
        self._proc.entities[self._id] = self
        node._entities[self.kind].append(self)
        self._loc = None

    def _changed(self):
        if self.node.executor:
            self.node.executor._notify()

    def _where(self):
        return self._loc

    def _complete(self, result):
        pass

    def _drop(self):
        self._proc.entities.pop(self._id, None)
        lst = self.node._entities[self.kind]
        if self in lst:
            lst.remove(self)
            _rt.post('drop', e=self._id)

    def destroy(self):
        self._drop()


class Publisher(Entity):
    kind = 'pub'

    def __init__(self, node, msg_type, topic, q, group):
        super().__init__(node, group)
        self.msg_type = msg_type
        self.topic = topic
        self.qos_profile = q
        self.topic_name = node._resolve(topic)
        _rt.post('pub', n=node._id, e=self._id, topic=self.topic_name, type=msg_type._type, qos=q._wire())

    def publish(self, msg):
        if not isinstance(msg, self.msg_type):
            raise TypeError(f'Expected {self.msg_type}, got {type(msg)}')
        _rt.post('publish', e=self._id, msg=_msgs.to_wire(msg))

    def get_subscription_count(self):
        return next((t[3] for t in _rt.cur.graph['topics'] if t[0] == self.topic_name), 0)

    def assert_liveliness(self):
        pass


class Subscription(Entity):
    kind = 'sub'

    def __init__(self, node, msg_type, topic, callback, q, group, raw=False):
        if not callable(callback):
            raise TypeError(f"'{type(callback).__name__}' object is not callable")
        super().__init__(node, group)
        self.msg_type = msg_type
        self.callback = callback
        self.qos_profile = q
        self.topic = topic
        self.topic_name = node._resolve(topic)
        self._q = collections.deque(maxlen=q.depth or None)
        self._loc = _lines(callback)
        try:
            self._info = len([p for p in inspect.signature(callback).parameters.values() if p.default is p.empty and p.kind in (0, 1)]) == 2
        except (TypeError, ValueError):
            self._info = False
        _rt.post('sub', n=node._id, e=self._id, topic=self.topic_name, type=msg_type._type, qos=q._wire())

    def _on(self, kind, m):
        self._q.append((m['msg'], m.get('info')))
        self._changed()

    def _ready(self):
        return bool(self._q)

    def _take(self):
        d, info = self._q.popleft()
        msg = _msgs.from_wire(self.msg_type._type, d)
        return (lambda: self.callback(msg, info)) if self._info else (lambda: self.callback(msg))

    def get_publisher_count(self):
        return next((t[2] for t in _rt.cur.graph['topics'] if t[0] == self.topic_name), 0)


class Timer(Entity):
    kind = 'timer'

    def __init__(self, node, period, callback, group, clock=None, autostart=True):
        if isinstance(period, bool) or not isinstance(period, (int, float)):
            raise TypeError(f'timer_period_sec must be a number, got {type(period).__name__}')
        super().__init__(node, group)
        self.callback = callback
        self._period = float(period)
        self._due = False
        self._cancelled = not autostart
        self._loc = _lines(callback) if callback else None
        self._waits = []
        self._last = _rt.clock_ms()
        if autostart:
            _rt.post('timer', e=self._id, ms=self._period * 1000)

    timer_period_ns = property(lambda s: int(s._period * 1e9), lambda s, v: s._set(v))

    def _set(self, ns):
        self._period = ns / 1e9
        self.reset()

    def _on(self, kind, m):
        self._due = True
        self._changed()

    def _ready(self):
        c = self.node._clock
        return self._due and not self._cancelled and not (c.ros_time_is_active and c._sim is None)

    def _take(self):
        self._due = False
        self._last = _rt.clock_ms()
        if self._waits:
            w, self._waits = self._waits, []
            for x in w:
                x.set()
        return self.callback or (lambda: None)

    def cancel(self):
        self._cancelled = True
        self._due = False
        _rt.post('timer_cancel', e=self._id)

    def is_canceled(self):
        return self._cancelled

    def is_ready(self):
        return self._due

    def reset(self):
        self._cancelled = False
        self._due = False
        _rt.post('timer', e=self._id, ms=self._period * 1000)

    def time_since_last_call(self):
        return int((_rt.clock_ms() - self._last) * 1e6)

    def time_until_next_call(self):
        return None if self._cancelled else int(self._period * 1e9) - self.time_since_last_call()


class Rate:
    def __init__(self, timer):
        self._timer = timer

    @_rt.blocking
    async def sleep(self):
        w = _rt.Wait()
        self._timer._waits.append(w)
        await w

    def destroy(self):
        self._timer.cancel()


class Service(Entity):
    kind = 'service'

    def __init__(self, node, srv_type, name, callback, group):
        super().__init__(node, group)
        self.srv_type = srv_type
        self.srv_name = self.service_name = node._resolve(name)
        self.callback = callback
        self._q = collections.deque()
        self._loc = _lines(callback)
        self._rid = None
        _rt.post('srv', n=node._id, e=self._id, name=self.srv_name, type=srv_type._type)

    def _on(self, kind, m):
        self._q.append((m['rid'], m['req']))
        self._changed()

    def _ready(self):
        return bool(self._q)

    def _take(self):
        rid, req = self._q.popleft()
        request = _msgs.from_wire(self.srv_type._type + '_Request', req)

        def call():
            self._rids = getattr(self, '_rids', collections.deque())
            self._rids.append(rid)
            return self.callback(request, self.srv_type.Response())
        return call

    def _complete(self, result):
        rid = self._rids.popleft()
        if not isinstance(result, self.srv_type.Response):
            raise TypeError(f"service '{self.srv_name}' callback returned {type(result).__name__}, expected {self.srv_type.__name__}.Response. Does it end with 'return response'?")
        _rt.post('srv_res', rid=rid, res=_msgs.to_wire(result))


class _ParamEntity(Entity):
    kind = 'service'

    def __init__(self, node):
        super().__init__(node, None)
        self._q = collections.deque()

    def _on(self, kind, m):
        self._q.append(m)
        self._changed()

    def _ready(self):
        return bool(self._q)

    def _take(self):
        m = self._q.popleft()

        def call():
            v = m['value']
            t = Parameter.Type[v['t'].upper().replace(' ', '_')]
            r = self.node._set_one(Parameter(m['name'], t, _typed(v)), tell=False)
            _rt.post('param_res', rid=m['rid'], ok=r.successful, reason=r.reason)
        return call


def _typed(v):
    t, x = v['t'], v['v']
    return float(x) if t == 'double' else [float(y) for y in x] if t == 'double_array' else list(x) if t.endswith('_array') else x


class Client(Entity):
    kind = 'client'

    def __init__(self, node, srv_type, name, group):
        super().__init__(node, group)
        self.srv_type = srv_type
        self.srv_name = self.service_name = node._resolve(name)
        self._pending = {}
        self._q = collections.deque()
        _rt.post('client', n=node._id, e=self._id, name=self.srv_name, type=srv_type._type)

    def service_is_ready(self):
        return any(s[0] == self.srv_name and s[1] == self.srv_type._type for s in _rt.cur.graph['services'])

    @_rt.blocking
    async def wait_for_service(self, timeout_sec=None):
        return await _wait_graph(self.node.context, self.service_is_ready, timeout_sec)

    def call_async(self, request):
        if not isinstance(request, self.srv_type.Request):
            raise TypeError(f'Expected {self.srv_type.Request}, got {type(request)}')
        rid = _rt.new_id()
        fut = Future(executor=self.node.executor)
        self._pending[rid] = fut
        _rt.post('request', e=self._id, rid=rid, req=_msgs.to_wire(request))
        return fut

    @_rt.blocking
    async def call(self, request, timeout_sec=None):
        fut = self.call_async(request)
        w = _rt.Wait()
        fut.add_done_callback(lambda f: w.set('done'))
        if timeout_sec is not None and timeout_sec >= 0:
            _rt.wake_after(timeout_sec * 1000, w)
        if await w == 'timeout':
            from rclpy.executors import TimeoutException
            raise TimeoutException()
        return fut.result()

    def remove_pending_request(self, future):
        self._pending = {k: v for k, v in self._pending.items() if v is not future}

    def _on(self, kind, m):
        self._q.append((m['rid'], m['res']))
        self._changed()

    def _ready(self):
        return bool(self._q)

    def _take(self):
        rid, res = self._q.popleft()
        fut = self._pending.pop(rid, None)
        return (lambda: fut.set_result(_msgs.from_wire(self.srv_type._type + '_Response', res))) if fut else (lambda: None)


async def _wait_graph(ctx, ready, timeout):
    end = None if timeout is None or timeout < 0 else _rt.clock_ms() + timeout * 1000
    while ctx.ok() and not ready():
        w = _rt.Wait()
        _rt.cur.graph_wait.tasks.append(_rt._Poke(w))
        if end is not None:
            left = end - _rt.clock_ms()
            if left <= 1e-6:
                return False
            _rt.wake_after(left, w)
        await w
    return ready()


class GuardCondition(Entity):
    kind = 'timer'

    def __init__(self, node, callback, group):
        super().__init__(node, group)
        self.callback = callback
        self._due = False

    def trigger(self):
        self._due = True
        self._changed()

    def _ready(self):
        return self._due

    def _take(self):
        self._due = False
        return self.callback


class Node:
    def __init__(self, node_name, *, context=None, cli_args=None, namespace=None, use_global_arguments=True, enable_rosout=True, start_parameter_services=True,
                 parameter_overrides=None, allow_undeclared_parameters=False, automatically_declare_parameters_from_overrides=False, enable_logger_service=False):
        ctx = context or get_default_context()
        if not ctx.ok():
            raise NotInitializedException('rclpy.init() has not been called' if not ctx._started else 'the context has been shut down', ctx)
        self.context = ctx
        ra = _rt.cur.rosargs
        name, ns = node_name, namespace or ''
        for r in ra['remaps']:
            if r['node'] and r['node'] != node_name:
                continue
            if r['from'] in ('__node', '__name'):
                name = r['to']
            if r['from'] == '__ns':
                ns = r['to']
        if not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*', name or ''):
            bad = re.search(r'[^A-Za-z0-9_]', name or '')
            why = "node name must not contain characters other than alphanumerics or '_'" if bad else 'node name must not be empty' if not name else 'node name must not start with a number'
            raise InvalidNodeNameException(f"Invalid node name: {why}:\n  '{name}'\n   {' ' * (bad.start() if bad else 0)}^")
        if not ns.startswith('/'):
            ns = '/' + ns
        self._name = name
        self._base = node_name
        self._ns = ns if ns == '/' else ns.rstrip('/')
        self._fq = f'/{name}' if self._ns == '/' else f'{self._ns}/{name}'
        self._id = _rt.new_id()
        self._entities = {k: [] for k in ('timer', 'sub', 'client', 'service', 'action', 'pub')}
        self.default_callback_group = MutuallyExclusiveCallbackGroup()
        self.executor = None
        self._clock = ROSClock()
        self._params = {}
        self._descs = {}
        self._on_set = []
        self._post_set = []
        self._allow = allow_undeclared_parameters
        self._over = {o['name']: o for o in ra['params'] if not o['node'] or o['node'] in ('/**', self._fq, name, '/' + name, node_name)}
        for p in parameter_overrides or []:
            self._over[p.name] = {'name': p.name, 'value': {'t': p.type_.name.lower(), 'v': p.value}}
        _rt.cur.nodes[self._id] = self
        _rt.post('node', n=self._id, name=name, ns=self._ns, base=node_name)
        self._logger = RcutilsLogger(name if self._ns == '/' else f"{self._ns[1:].replace('/', '.')}.{name}", self._id)
        self._pe = _ParamEntity(self)
        _rt.post('params', n=self._id, e=self._pe._id)
        self.declare_parameter('use_sim_time', False)
        if automatically_declare_parameters_from_overrides:
            for k in self._over:
                if k not in self._params:
                    self.declare_parameter(k, _typed(self._over[k]['value']))

    # ---- names ----
    def _resolve(self, name):
        if not isinstance(name, str) or not name or re.search(r'[^A-Za-z0-9_/~{}]', name) or re.search(r'(^|/)[0-9]', name) or '//' in name or (len(name) > 1 and name.endswith('/')):
            raise InvalidTopicNameException(f"Invalid topic name: topic name must not contain characters other than alphanumerics, '_', '~', '{{', or '}}', and no part may start with a number:\n  '{name}'")

        def full(n):
            if n.startswith('/'):
                return n
            if n == '~':
                return self._fq
            if n.startswith('~/'):
                return f'{self._fq}/{n[2:]}'
            return f'/{n}' if self._ns == '/' else f'{self._ns}/{n}'
        me = full(name)
        for r in _rt.cur.rosargs['remaps']:
            if not r['from'].startswith('__') and (not r['node'] or r['node'] in (self._base, self._name)) and full(r['from']) == me:
                return full(r['to'])
        return me

    def get_name(self):
        return self._name

    def get_namespace(self):
        return self._ns

    def get_fully_qualified_name(self):
        return self._fq

    def get_logger(self):
        return self._logger

    def get_clock(self):
        return self._clock

    def resolve_topic_name(self, topic, *, only_expand=False):
        return self._resolve(topic)

    resolve_service_name = resolve_topic_name

    # ---- entities ----
    def _type(self, t, kind):
        if getattr(t, '_kind', None) != kind:
            what = {'msg': 'message', 'srv': 'service', 'action': 'action'}[kind]
            raise AttributeError(f"type object '{getattr(t, '__name__', t)}' has no attribute '_TYPE_SUPPORT'. This might be a ROS 1 {what} type but it should be a ROS 2 {what} type. Make sure to source your ROS 2 workspace after your ROS 1 workspace.")

    def create_publisher(self, msg_type, topic, qos_profile, *, callback_group=None, event_callbacks=None, qos_overriding_options=None, publisher_class=None):
        q = _qos(qos_profile)
        self._type(msg_type, 'msg')
        return Publisher(self, msg_type, topic, q, callback_group)

    def create_subscription(self, msg_type, topic, callback, qos_profile, *, callback_group=None, event_callbacks=None, qos_overriding_options=None, raw=False, content_filter_options=None):
        q = _qos(qos_profile)
        self._type(msg_type, 'msg')
        return Subscription(self, msg_type, topic, callback, q, callback_group, raw)

    def create_service(self, srv_type, srv_name, callback, *, qos_profile=None, callback_group=None):
        self._type(srv_type, 'srv')
        return Service(self, srv_type, srv_name, callback, callback_group)

    def create_client(self, srv_type, srv_name, *, qos_profile=None, callback_group=None):
        self._type(srv_type, 'srv')
        return Client(self, srv_type, srv_name, callback_group)

    def create_timer(self, timer_period_sec, callback, callback_group=None, clock=None, autostart=True):
        return Timer(self, timer_period_sec, callback, callback_group, clock, autostart)

    def create_rate(self, frequency, clock=None):
        if frequency <= 0:
            raise ValueError('frequency must be > 0')
        from rclpy.callback_groups import ReentrantCallbackGroup
        return Rate(Timer(self, 1.0 / frequency, None, ReentrantCallbackGroup()))

    def create_guard_condition(self, callback, callback_group=None):
        return GuardCondition(self, callback, callback_group)

    def destroy_publisher(self, e):
        e._drop()
        return True

    destroy_subscription = destroy_client = destroy_service = destroy_publisher

    def destroy_timer(self, e):
        e.cancel()
        e._drop()
        return True

    def destroy_rate(self, r):
        self.destroy_timer(r._timer)

    def destroy_node(self):
        if self._id in _rt.cur.nodes:
            for lst in self._entities.values():
                for e in list(lst):
                    _rt.cur.entities.pop(e._id, None)
                lst.clear()
            _rt.cur.nodes.pop(self._id)
            _rt.post('destroy', n=self._id)
            if self.executor:
                self.executor.remove_node(self)

    timers = property(lambda s: iter(s._entities['timer']))
    subscriptions = property(lambda s: iter(s._entities['sub']))
    publishers = property(lambda s: iter(s._entities['pub']))

    # ---- parameters ----
    def declare_parameter(self, name, value=None, descriptor=None, ignore_override=False):
        if name in self._params:
            raise ParameterAlreadyDeclaredException(name)
        typed = None
        if isinstance(value, Parameter.Type):
            typed, value = value, None
        p = Parameter(name, None, value)
        want = typed or p.type_
        dyn = bool(descriptor and descriptor.dynamic_typing) or (value is None and typed is None)
        o = None if ignore_override else self._over.get(name)
        if o:
            t = Parameter.Type[o['value']['t'].upper().replace(' ', '_')]
            v = _typed(o['value'])
            if want == Parameter.Type.INTEGER_ARRAY and t == Parameter.Type.STRING_ARRAY and not v:
                t = want
            q = Parameter(name, t, v)
            if not dyn and t != want:
                raise InvalidParameterTypeException(q, want.name)
            p = q
        why = self._range(p, descriptor)
        if why:
            raise InvalidParameterValueException(name, p.value, why)
        self._params[name] = p
        self._descs[name] = descriptor
        d = {'read_only': bool(descriptor and descriptor.read_only), 'dynamic': dyn, 'description': descriptor.description if descriptor else ''}
        if descriptor and len(descriptor.floating_point_range):
            r = descriptor.floating_point_range[0]
            d['float_range'] = [r.from_value, r.to_value, r.step]
        if descriptor and len(descriptor.integer_range):
            r = descriptor.integer_range[0]
            d['int_range'] = [r.from_value, r.to_value, r.step]
        _rt.post('declare', n=self._id, name=name, value=_wire(p), desc=d)
        if name == 'use_sim_time':
            self._sim(p.value)
        return p

    def declare_parameters(self, namespace, parameters, ignore_override=False):
        return [self.declare_parameter(f'{namespace}.{x[0]}' if namespace else x[0], *x[1:]) for x in parameters]

    def undeclare_parameter(self, name):
        if name not in self._params:
            raise ParameterNotDeclaredException(name)
        del self._params[name]

    def has_parameter(self, name):
        return name in self._params

    def get_parameter(self, name):
        if name not in self._params:
            if self._allow:
                return Parameter(name, Parameter.Type.NOT_SET, None)
            raise ParameterNotDeclaredException(name)
        return self._params[name]

    def get_parameters(self, names):
        return [self.get_parameter(n) for n in names]

    def get_parameter_or(self, name, alternative=None):
        return self._params.get(name) or alternative or Parameter(name, Parameter.Type.NOT_SET, None)

    def get_parameters_by_prefix(self, prefix):
        pre = prefix + '.' if prefix else ''
        return {k[len(pre):]: v for k, v in self._params.items() if k.startswith(pre)}

    def describe_parameter(self, name):
        from rcl_interfaces.msg import ParameterDescriptor
        return self._descs.get(name) or ParameterDescriptor(name=name, type=self.get_parameter(name).type_.value)

    def set_parameters(self, parameters):
        for p in parameters:
            if p.name not in self._params and not self._allow:
                raise ParameterNotDeclaredException(p.name)
        return [self._set_one(p) for p in parameters]

    def set_parameters_atomically(self, parameters):
        from rcl_interfaces.msg import SetParametersResult
        for r in self.set_parameters(parameters):
            if not r.successful:
                return r
        return SetParametersResult(successful=True)

    def add_on_set_parameters_callback(self, callback):
        self._on_set.insert(0, callback)

    def add_post_set_parameters_callback(self, callback):
        self._post_set.insert(0, callback)

    def remove_on_set_parameters_callback(self, callback):
        self._on_set.remove(callback)

    def _range(self, p, d):
        r = d and (d.floating_point_range if p.type_ == Parameter.Type.DOUBLE else d.integer_range if p.type_ == Parameter.Type.INTEGER else [])
        if r and not r[0].from_value <= p.value <= r[0].to_value:
            return f'Parameter {p.name} is out of range. Min: {r[0].from_value}, Max: {r[0].to_value}, value: {p.value}'
        return ''

    def _set_one(self, p, tell=True):
        from rcl_interfaces.msg import SetParametersResult
        old = self._params.get(p.name)
        d = self._descs.get(p.name)
        why = self._range(p, d)
        if not why and old and old.type_ != p.type_ and old.type_ != Parameter.Type.NOT_SET and not (d and d.dynamic_typing):
            why = f"Wrong parameter type, expected '{old.type_}' got '{p.type_}'"
        if why:
            return SetParametersResult(successful=False, reason=why)
        for cb in list(self._on_set):
            r = cb([p])
            if not isinstance(r, SetParametersResult):
                raise TypeError(f'the parameter callback must return a SetParametersResult, got {type(r).__name__}')
            if not r.successful:
                return r
        self._params[p.name] = p
        if p.name == 'use_sim_time':
            self._sim(p.value)
        if tell:
            _rt.post('param', n=self._id, name=p.name, value=_wire(p))
        for cb in list(self._post_set):
            cb([p])
        return SetParametersResult(successful=True)

    def _sim(self, on):
        self._clock.ros_time_is_active = bool(on)
        if on and not getattr(self, '_clock_sub', None):
            from rclpy.callback_groups import ReentrantCallbackGroup
            from rclpy.qos import QoSProfile, ReliabilityPolicy
            from rosgraph_msgs.msg import Clock as M

            def tick(m):
                self._clock._sim = m.clock.sec * 1000000000 + m.clock.nanosec
            self._clock_sub = Subscription(self, M, '/clock', tick, QoSProfile(depth=1, reliability=ReliabilityPolicy.BEST_EFFORT), ReentrantCallbackGroup())
            self._clock_sub._on = lambda k, m: (setattr(self._clock, '_sim', m['msg']['clock']['sec'] * 1000000000 + m['msg']['clock']['nanosec']), self._clock_sub._changed())

    # ---- graph ----
    def get_node_names(self):
        return [n[0] for n in _rt.cur.graph['nodes']]

    def get_node_names_and_namespaces(self):
        return [tuple(n) for n in _rt.cur.graph['nodes']]

    def get_fully_qualified_node_names(self):
        return [f'/{n}' if s == '/' else f'{s}/{n}' for n, s in _rt.cur.graph['nodes']]

    def get_topic_names_and_types(self, no_demangle=False):
        return [(t[0], list(t[1])) for t in _rt.cur.graph['topics']]

    def get_service_names_and_types(self):
        return [(s[0], [s[1]]) for s in _rt.cur.graph['services']]

    def count_publishers(self, topic):
        return next((t[2] for t in _rt.cur.graph['topics'] if t[0] == self._resolve(topic)), 0)

    def count_subscribers(self, topic):
        return next((t[3] for t in _rt.cur.graph['topics'] if t[0] == self._resolve(topic)), 0)

    def __enter__(self):
        return self

    def __exit__(self, *e):
        self.destroy_node()


def _wire(p):
    v = p.value
    return {'t': 'not set' if p.type_ == Parameter.Type.NOT_SET else p.type_.name.lower(), 'v': list(v) if p.type_.value > 5 and v is not None else v}
#=== rclpy/client.py
from rclpy.node import Client  # noqa: F401
#=== rclpy/publisher.py
from rclpy.node import Publisher  # noqa: F401
#=== rclpy/subscription.py
from rclpy.node import Subscription  # noqa: F401
#=== rclpy/service.py
from rclpy.node import Service  # noqa: F401
#=== rclpy/timer.py
from rclpy.node import Rate, Timer  # noqa: F401
#=== rclpy/lifecycle/__init__.py
"""Managed nodes in Python."""
from enum import Enum

import n2r_rt as _rt

from rclpy.node import Entity, Node


class TransitionCallbackReturn(Enum):
    SUCCESS = 97
    FAILURE = 98
    ERROR = 99


class State:
    def __init__(self, label, state_id):
        self.label = label
        self.state_id = state_id


LifecycleState = State


class _Lc(Entity):
    kind = 'service'

    def __init__(self, node):
        super().__init__(node, None)
        self._q = []

    def _on(self, kind, m):
        self._q.append(m)
        self._changed()

    def _ready(self):
        return bool(self._q)

    def _take(self):
        m = self._q.pop(0)

        def call():
            r = getattr(self.node, 'on_' + m['name'])(State(m['from'], 0))
            _rt.post('lc_res', rid=m['rid'], ok=r == TransitionCallbackReturn.SUCCESS)
            if r == TransitionCallbackReturn.SUCCESS:
                self.node._state = m['to']
        return call


class LifecycleNode(Node):
    def __init__(self, node_name, **kw):
        super().__init__(node_name, **kw)
        self._state = 'unconfigured'
        self._lc = _Lc(self)
        _rt.post('lifecycle', n=self._id, e=self._lc._id)

    def _ok(self, state):
        return TransitionCallbackReturn.SUCCESS

    on_configure = on_activate = on_deactivate = on_cleanup = on_shutdown = on_error = _ok

    def create_lifecycle_publisher(self, *a, **kw):
        p = self.create_publisher(*a, **kw)
        send = p.publish

        def publish(msg):
            if self._state == 'active':
                send(msg)
        p.publish = publish
        return p


#=== rclpy/action/__init__.py
import collections

import n2r_msgs as _msgs
import n2r_rt as _rt

from rclpy.node import Entity, _lines, _wait_graph
from rclpy.task import Future


class GoalResponse:
    REJECT = 1
    ACCEPT = 2


class CancelResponse:
    REJECT = 1
    ACCEPT = 2


class GoalStatus:
    STATUS_UNKNOWN = 0
    STATUS_ACCEPTED = 1
    STATUS_EXECUTING = 2
    STATUS_CANCELING = 3
    STATUS_SUCCEEDED = 4
    STATUS_CANCELED = 5
    STATUS_ABORTED = 6


class ServerGoalHandle:
    def __init__(self, server, gid, goal):
        self._server = server
        self.goal_id = gid
        self.request = goal
        self.status = GoalStatus.STATUS_EXECUTING
        self._final = None

    is_active = property(lambda s: s.status in (1, 2, 3))
    is_cancel_requested = property(lambda s: s.status == GoalStatus.STATUS_CANCELING)

    def publish_feedback(self, fb):
        if not isinstance(fb, self._server._type.Feedback):
            raise TypeError(f'Expected {self._server._type.Feedback}, got {type(fb)}')
        _rt.post('feedback', gid=self.goal_id, msg=_msgs.to_wire(fb))

    def execute(self, execute_callback=None):
        self._server._run_goal(self, execute_callback)

    def _end(self, st, response):
        self.status = st
        self._final = response

    def succeed(self, response=None):
        self._end(GoalStatus.STATUS_SUCCEEDED, response)

    def abort(self, response=None):
        self._end(GoalStatus.STATUS_ABORTED, response)

    def canceled(self, response=None):
        self._end(GoalStatus.STATUS_CANCELED, response)


class _Part(Entity):
    """One queue of an action server or client."""
    kind = 'action'

    def __init__(self, node, group, run, loc=None):
        super().__init__(node, group)
        self._q = collections.deque()
        self._runs = run
        self._loc = loc
        self._ctx = collections.deque()

    def push(self, x):
        self._q.append(x)
        self._changed()

    def _ready(self):
        return bool(self._q)

    def _take(self):
        x = self._q.popleft()
        fn, after = self._runs(x)

        def call():
            self._ctx.append(after)
            return fn()
        return call

    def _complete(self, r):
        after = self._ctx.popleft()
        if after:
            after(r)


class ActionServer(Entity):
    kind = 'action'

    def __init__(self, node, action_type, action_name, execute_callback, *, callback_group=None, goal_callback=None, handle_accepted_callback=None, cancel_callback=None, **kw):
        node._type(action_type, 'action')
        super().__init__(node, callback_group)
        self._type = action_type
        self._handles = {}
        self._execute = execute_callback
        self._goal_cb = goal_callback or (lambda g: GoalResponse.ACCEPT)
        self._cancel_cb = cancel_callback or (lambda g: CancelResponse.REJECT)
        self._accepted_cb = handle_accepted_callback or (lambda g: g.execute())
        self._goals = _Part(node, callback_group, self._do_goal, _lines(self._goal_cb))
        self._cancels = _Part(node, callback_group, self._do_cancel, _lines(self._cancel_cb))
        self._works = _Part(node, callback_group, self._do_work, _lines(execute_callback))
        _rt.post('aserver', n=node._id, e=self._id, name=node._resolve(action_name), type=action_type._type)

    def register_execute_callback(self, fn):
        self._execute = fn

    def _ready(self):
        return False

    def _on(self, kind, m):
        if kind == 'goal':
            self._goals.push(m)
        elif kind == 'cancel':
            self._cancels.push(m)
        elif kind == 'canceling' and m['gid'] in self._handles:
            self._handles[m['gid']].status = GoalStatus.STATUS_CANCELING

    def _do_goal(self, m):
        g = _msgs.from_wire(self._type._type + '_Goal', m['goal'])

        def after(r):
            ok = r == GoalResponse.ACCEPT
            _rt.post('goal_res', gid=m['gid'], ok=ok)
            if ok:
                h = ServerGoalHandle(self, m['gid'], g)
                self._handles[m['gid']] = h
                self._accepted_cb(h)
        return (lambda: self._goal_cb(g)), after

    def _do_cancel(self, m):
        h = self._handles.get(m['gid'])

        def after(r):
            ok = h is not None and r == CancelResponse.ACCEPT
            if ok:
                h.status = GoalStatus.STATUS_CANCELING
            _rt.post('cancel_res', gid=m['gid'], ok=ok)
        return (lambda: self._cancel_cb(h) if h else CancelResponse.REJECT), after

    def _run_goal(self, h, fn=None):
        self._works.push((h, fn or self._execute))

    def _do_work(self, x):
        h, fn = x

        def after(r):
            r = r if r is not None else h._final
            if r is None:
                r = self._type.Result()
            elif not isinstance(r, self._type.Result):
                raise TypeError(f"execute_callback returned {type(r).__name__}, expected {self._type.__name__}.Result")
            if h.status in (1, 2, 3):
                self.node.get_logger().warning('Goal state not set, assuming aborted. Goal ID: ' + h.goal_id)
                h.status = GoalStatus.STATUS_ABORTED
            self._handles.pop(h.goal_id, None)
            _rt.post('result', gid=h.goal_id, status=h.status, msg=_msgs.to_wire(r))
        return (lambda: fn(h)), after

    def destroy(self):
        for e in (self, self._goals, self._cancels, self._works):
            e._drop()


class _ResultResponse:
    def __init__(self, status, result):
        self.status = status
        self.result = result


class ClientGoalHandle:
    def __init__(self, client, gid, accepted):
        self._client = client
        self.goal_id = gid
        self.accepted = accepted
        self.status = GoalStatus.STATUS_ACCEPTED if accepted else GoalStatus.STATUS_UNKNOWN
        self._result = Future(executor=client.node.executor)
        self._cancel = None

    def get_result_async(self):
        return self._result

    @_rt.blocking
    async def get_result(self):
        return await self._result

    def cancel_goal_async(self):
        self._cancel = Future(executor=self._client.node.executor)
        _rt.post('cancel', e=self._client._id, gid=self.goal_id)
        return self._cancel


class _CancelResponse:
    def __init__(self, ok, gid):
        self.return_code = 0 if ok else 1
        self.goals_canceling = [gid] if ok else []


class _Feedback:
    def __init__(self, gid, fb):
        self.goal_id = gid
        self.feedback = fb


class ActionClient(Entity):
    kind = 'action'

    def __init__(self, node, action_type, action_name, *, callback_group=None, **kw):
        node._type(action_type, 'action')
        super().__init__(node, callback_group)
        self._type = action_type
        self._name = node._resolve(action_name)
        self._q = collections.deque()
        self._sent = {}
        self._handles = {}
        _rt.post('aclient', n=node._id, e=self._id, name=self._name, type=action_type._type)

    def server_is_ready(self):
        return any(a[0] == self._name and a[1] == self._type._type and a[2] for a in _rt.cur.graph['actions'])

    @_rt.blocking
    async def wait_for_server(self, timeout_sec=None):
        return await _wait_graph(self.node.context, self.server_is_ready, timeout_sec)

    def send_goal_async(self, goal, feedback_callback=None, goal_uuid=None):
        if not isinstance(goal, self._type.Goal):
            raise TypeError(f'Expected {self._type.Goal}, got {type(goal)}')
        rid = _rt.new_id()
        fut = Future(executor=self.node.executor)
        self._sent[rid] = (fut, feedback_callback)
        _rt.post('send_goal', e=self._id, rid=rid, goal=_msgs.to_wire(goal))
        return fut

    @_rt.blocking
    async def send_goal(self, goal, **kw):
        h = await self.send_goal_async(goal, **kw)
        return await h.get_result_async() if h.accepted else None

    def _on(self, kind, m):
        self._q.append((kind, m))
        self._changed()

    def _ready(self):
        return bool(self._q)

    def _take(self):
        kind, m = self._q.popleft()

        def call():
            if kind == 'accepted':
                fut, fb = self._sent.pop(m['rid'])
                h = ClientGoalHandle(self, m['gid'], m['ok'])
                h._fb = fb
                if m['ok']:
                    self._handles[m['gid']] = h
                fut.set_result(h)
                return None
            h = self._handles.get(m['gid'])
            if h is None:
                return None
            if kind == 'feedback':
                return h._fb(_Feedback(m['gid'], _msgs.from_wire(self._type._type + '_Feedback', m['msg']))) if h._fb else None
            if kind == 'result':
                h.status = m['status']
                self._handles.pop(m['gid'])
                h._result.set_result(_ResultResponse(m['status'], _msgs.from_wire(self._type._type + '_Result', m['msg'])))
            elif kind == 'canceled' and h._cancel:
                h._cancel.set_result(_CancelResponse(m['ok'], m['gid']))
            return None
        return call
#=== rclpy/action/server.py
from rclpy.action import ActionServer, CancelResponse, GoalResponse, ServerGoalHandle  # noqa: F401
#=== rclpy/action/client.py
from rclpy.action import ActionClient, ClientGoalHandle, GoalStatus  # noqa: F401
#=== rclpy/wait_for_message.py
import n2r_rt as _rt


@_rt.blocking
async def wait_for_message(msg_type, node, topic, *, qos_profile=1, time_to_wait=-1):
    from rclpy.callback_groups import ReentrantCallbackGroup
    got = []
    w = _rt.Wait()

    def cb(m):
        got.append(m)
        w.set('msg')
    s = node.create_subscription(msg_type, topic, cb, qos_profile, callback_group=ReentrantCallbackGroup())
    s._on = lambda k, m: cb(__import__('n2r_msgs').from_wire(msg_type._type, m['msg']))
    if time_to_wait >= 0:
        _rt.wake_after(time_to_wait * 1000, w)
    await w
    node.destroy_subscription(s)
    return (True, got[0]) if got else (False, None)
#=== tf2_ros/__init__.py
"""tf2 for Python: a time-indexed tree of frames."""
import math

import n2r_rt as _rt

from rclpy.duration import Duration
from rclpy.time import Time


class TransformException(Exception):
    pass


class LookupException(TransformException):
    pass


class ConnectivityException(TransformException):
    pass


class ExtrapolationException(TransformException):
    pass


class InvalidArgumentException(TransformException):
    pass


class TimeoutException(TransformException):
    pass


def _mul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz)


def _rot(q, v):
    r = _mul(_mul(q, (*v, 0.0)), (-q[0], -q[1], -q[2], q[3]))
    return r[:3]


def _compose(a, b):
    r = _rot(a[1], b[0])
    return (tuple(x + y for x, y in zip(a[0], r)), _mul(a[1], b[1]))


def _inverse(a):
    q = (-a[1][0], -a[1][1], -a[1][2], a[1][3])
    return (tuple(-x for x in _rot(q, a[0])), q)


def _slerp(a, b, t):
    d = sum(x * y for x, y in zip(a, b))
    s = 1.0
    if d < 0:
        d, s = -d, -1.0
    if d < 0.9995:
        th = math.acos(d)
        k0, k1 = math.sin((1 - t) * th) / math.sin(th), s * math.sin(t * th) / math.sin(th)
    else:
        k0, k1 = 1 - t, s * t
    q = [x * k0 + y * k1 for x, y in zip(a, b)]
    n = math.sqrt(sum(x * x for x in q))
    return tuple(x / n for x in q)


class Buffer:
    def __init__(self, cache_time=None, node=None):
        self._f = {}
        self._keep = cache_time.nanoseconds if cache_time else 10 * 10**9
        self._news = _rt.Wait()

    def set_transform(self, ts, authority, static=False):
        t, q = ts.transform.translation, ts.transform.rotation
        ns = ts.header.stamp.sec * 10**9 + ts.header.stamp.nanosec
        e = (ns, ((t.x, t.y, t.z), (q.x, q.y, q.z, q.w)))
        f = self._f.get(ts.child_frame_id)
        if f is None or f[0] != ts.header.frame_id or f[1] != static:
            f = self._f[ts.child_frame_id] = [ts.header.frame_id, static, []]
        if static:
            f[2] = [e]
        elif not f[2] or ns >= f[2][-1][0]:
            f[2].append(e)
            while len(f[2]) > 2 and f[2][0][0] < ns - self._keep:
                f[2].pop(0)
        w, self._news = self._news, _rt.Wait()
        w.set()

    def set_transform_static(self, ts, authority):
        self.set_transform(ts, authority, True)

    def _has(self, n):
        return n in self._f or any(f[0] == n for f in self._f.values())

    def _chain(self, n):
        out = [n]
        while n in self._f and self._f[n][0] not in out:
            n = self._f[n][0]
            out.append(n)
        return out

    def _at(self, name, ns, target, source):
        _, static, lst = self._f[name]
        if static or not ns:
            return lst[-1][1]
        tail = f'when looking up transform from frame [{source}] to frame [{target}]'
        s = lambda x: f'{x / 1e9:.6f}'  # noqa: E731
        if ns > lst[-1][0]:
            raise ExtrapolationException(f'Lookup would require extrapolation into the future.  Requested time {s(ns)} but the latest data is at time {s(lst[-1][0])}, {tail}')
        if ns < lst[0][0]:
            raise ExtrapolationException(f'Lookup would require extrapolation into the past.  Requested time {s(ns)} but the earliest data is at time {s(lst[0][0])}, {tail}')
        i = len(lst) - 1
        while i > 0 and lst[i - 1][0] >= ns:
            i -= 1
        if lst[i][0] == ns or i == 0:
            return lst[i][1]
        (t0, a), (t1, b) = lst[i - 1], lst[i]
        k = (ns - t0) / (t1 - t0)
        return (tuple(x + (y - x) * k for x, y in zip(a[0], b[0])), _slerp(a[1], b[1], k))

    def _core(self, target, source, ns):
        identity = ((0.0, 0.0, 0.0), (0.0, 0.0, 0.0, 1.0))
        if target == source and self._has(target):
            return identity, ns
        for n, role in ((target, 'target_frame'), (source, 'source_frame')):
            if not self._has(n):
                raise LookupException(f'"{n}" passed to lookupTransform argument {role} does not exist. ')
        a, b = self._chain(target), self._chain(source)
        common = next((n for n in a if n in b), None)
        if common is None:
            raise ConnectivityException(f"Could not find a connection between '{target}' and '{source}' because they are not part of the same tree.Tf has two or more unconnected trees.")
        up_a, up_b = a[:a.index(common)], b[:b.index(common)]
        if not ns:
            dyn = [self._f[n][2][-1][0] for n in up_a + up_b if not self._f[n][1]]
            ns = min(dyn) if dyn else 0

        def up(names):
            acc = identity
            for n in names:
                acc = _compose(self._at(n, ns, target, source), acc)
            return acc
        return _compose(_inverse(up(up_a)), up(up_b)), ns

    def lookup_transform(self, target_frame, source_frame, time, timeout=Duration()):
        ns = time.nanoseconds if isinstance(time, Time) else time.sec * 10**9 + time.nanosec
        try:
            return self._msg(target_frame, source_frame, ns)
        except TransformException:
            if timeout.nanoseconds <= 0:
                raise
        return self._later(target_frame, source_frame, ns, timeout.nanoseconds / 1e6)

    @_rt.blocking
    async def _later(self, target, source, ns, ms):
        end = _rt.clock_ms() + ms
        while True:
            try:
                return self._msg(target, source, ns)
            except TransformException:
                left = end - _rt.clock_ms()
                if left <= 1e-6:
                    raise
            w = _rt.Wait()
            self._news.tasks.append(_rt._Poke(w))
            _rt.wake_after(left, w)
            await w

    def _msg(self, target, source, ns):
        from geometry_msgs.msg import TransformStamped
        (t, q), at = self._core(target, source, ns)
        m = TransformStamped()
        m.header.frame_id = target
        m.header.stamp = Time(nanoseconds=at).to_msg()
        m.child_frame_id = source
        m.transform.translation.x, m.transform.translation.y, m.transform.translation.z = t
        m.transform.rotation.x, m.transform.rotation.y, m.transform.rotation.z, m.transform.rotation.w = q
        return m

    def can_transform(self, target_frame, source_frame, time, timeout=Duration(), return_debug_tuple=False):
        ns = time.nanoseconds if isinstance(time, Time) else time.sec * 10**9 + time.nanosec
        try:
            self._core(target_frame, source_frame, ns)
            return (True, '') if return_debug_tuple else True
        except TransformException as e:
            return (False, str(e)) if return_debug_tuple else False

    def transform(self, obj, target_frame, timeout=Duration(), new_type=None):
        import tf2_geometry_msgs as g
        ts = self._msg(target_frame, obj.header.frame_id, obj.header.stamp.sec * 10**9 + obj.header.stamp.nanosec)
        return {'PointStamped': g.do_transform_point, 'PoseStamped': g.do_transform_pose_stamped, 'Vector3Stamped': g.do_transform_vector3}[type(obj).__name__](obj, ts)

    def all_frames_as_yaml(self):
        return ''.join(f"{k}: \n  parent: '{v[0]}'\n" for k, v in self._f.items())

    def clear(self):
        self._f.clear()


class TransformListener:
    def __init__(self, buffer, node, *, spin_thread=False, qos=None, static_qos=None, static_only=False):
        from rclpy.callback_groups import ReentrantCallbackGroup
        from rclpy.qos import DurabilityPolicy, QoSProfile
        from tf2_msgs.msg import TFMessage
        self.buffer = buffer
        self.node = node
        g = ReentrantCallbackGroup()
        if not static_only:
            self.tf_sub = node.create_subscription(TFMessage, '/tf', self.callback, qos or QoSProfile(depth=100), callback_group=g)
        self.tf_static_sub = node.create_subscription(TFMessage, '/tf_static', self.static_callback, static_qos or QoSProfile(depth=100, durability=DurabilityPolicy.TRANSIENT_LOCAL), callback_group=g)

    def callback(self, m):
        for t in m.transforms:
            self.buffer.set_transform(t, 'default_authority')

    def static_callback(self, m):
        for t in m.transforms:
            self.buffer.set_transform_static(t, 'default_authority')


class TransformBroadcaster:
    _static = False

    def __init__(self, node, qos=None):
        from rclpy.qos import DurabilityPolicy, QoSProfile
        from tf2_msgs.msg import TFMessage
        self._m = TFMessage
        self._all = {}
        self.pub_tf = node.create_publisher(TFMessage, '/tf_static' if self._static else '/tf', qos or (QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL) if self._static else QoSProfile(depth=100)))

    def sendTransform(self, transform):
        ts = transform if isinstance(transform, (list, tuple)) else [transform]
        if self._static:
            for t in ts:
                self._all[t.child_frame_id] = t
            ts = list(self._all.values())
        self.pub_tf.publish(self._m(transforms=list(ts)))


class StaticTransformBroadcaster(TransformBroadcaster):
    _static = True


#=== tf2_ros/buffer.py
from tf2_ros import Buffer  # noqa: F401
#=== tf2_ros/transform_listener.py
from tf2_ros import TransformListener  # noqa: F401
#=== tf2_ros/transform_broadcaster.py
from tf2_ros import TransformBroadcaster  # noqa: F401
#=== tf2_ros/static_transform_broadcaster.py
from tf2_ros import StaticTransformBroadcaster  # noqa: F401
#=== tf2_geometry_msgs/__init__.py
import copy

from tf2_ros import _compose, _rot


def _tf(ts):
    t, q = ts.transform.translation, ts.transform.rotation
    return (t.x, t.y, t.z), (q.x, q.y, q.z, q.w)


def do_transform_point(p, ts):
    t, q = _tf(ts)
    r = copy.deepcopy(p)
    v = _rot(q, (p.point.x, p.point.y, p.point.z))
    r.point.x, r.point.y, r.point.z = (a + b for a, b in zip(v, t))
    r.header.frame_id = ts.header.frame_id
    return r


def do_transform_pose(pose, ts):
    r = copy.deepcopy(pose)
    o = pose.orientation
    (r.position.x, r.position.y, r.position.z), (r.orientation.x, r.orientation.y, r.orientation.z, r.orientation.w) = _compose(_tf(ts), ((pose.position.x, pose.position.y, pose.position.z), (o.x, o.y, o.z, o.w)))
    return r


def do_transform_pose_stamped(p, ts):
    r = copy.deepcopy(p)
    r.pose = do_transform_pose(p.pose, ts)
    r.header.frame_id = ts.header.frame_id
    return r


def do_transform_vector3(p, ts):
    r = copy.deepcopy(p)
    r.vector.x, r.vector.y, r.vector.z = _rot(_tf(ts)[1], (p.vector.x, p.vector.y, p.vector.z))
    r.header.frame_id = ts.header.frame_id
    return r
#=== serial/__init__.py
"""What pyserial says on a computer on which no serial device is plugged in."""
FIVEBITS, SIXBITS, SEVENBITS, EIGHTBITS = 5, 6, 7, 8
PARITY_NONE, PARITY_EVEN, PARITY_ODD = 'N', 'E', 'O'
STOPBITS_ONE, STOPBITS_ONE_POINT_FIVE, STOPBITS_TWO = 1, 1.5, 2


class SerialException(IOError):
    pass


class SerialTimeoutException(SerialException):
    pass


class Serial:
    def __init__(self, port=None, baudrate=9600, *args, timeout=None, **kw):
        self.port, self.baudrate, self.timeout, self.is_open = port, baudrate, timeout, False
        if port is not None:
            self.open()

    def open(self):
        if self.port is None:
            raise SerialException('Port must be configured before it can be used.')
        raise SerialException(2, f"could not open port {self.port}: [Errno 2] No such file or directory: '{self.port}'")

    def close(self):
        self.is_open = False
#=== serial/tools/__init__.py
#=== serial/tools/list_ports.py
def comports(include_links=False):
    return []


def grep(regexp, include_links=False):
    return iter(())
#=== tf_transformations/__init__.py
import math

from tf2_ros import _mul


def quaternion_from_euler(ai, aj, ak, axes='sxyz'):
    cr, sr, cp, sp, cy, sy = math.cos(ai / 2), math.sin(ai / 2), math.cos(aj / 2), math.sin(aj / 2), math.cos(ak / 2), math.sin(ak / 2)
    return [sr * cp * cy - cr * sp * sy, cr * sp * cy + sr * cp * sy, cr * cp * sy - sr * sp * cy, cr * cp * cy + sr * sp * sy]


def euler_from_quaternion(q, axes='sxyz'):
    x, y, z, w = q
    return (math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)), math.asin(max(-1.0, min(1.0, 2 * (w * y - z * x)))), math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)))


def quaternion_multiply(a, b):
    return list(_mul(tuple(a), tuple(b)))


def quaternion_inverse(q):
    return [-q[0], -q[1], -q[2], q[3]]


quaternion_conjugate = quaternion_inverse
#=== nav2_simple_commander/__init__.py
#=== nav2_simple_commander/robot_navigator.py
"""The Nav2 Simple Commander API."""
from enum import Enum

import rclpy
import n2r_rt as _rt

from rclpy.action import ActionClient, GoalStatus
from rclpy.duration import Duration
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, QoSProfile


class TaskResult(Enum):
    UNKNOWN = 0
    SUCCEEDED = 1
    CANCELED = 2
    FAILED = 3


class RunningTask(Enum):
    NONE = 0
    NAVIGATE_TO_POSE = 1
    NAVIGATE_THROUGH_POSES = 2
    FOLLOW_PATH = 3
    FOLLOW_WAYPOINTS = 4
    FOLLOW_GPS_WAYPOINTS = 5
    SPIN = 6
    BACKUP = 7
    DRIVE_ON_HEADING = 8
    ASSISTED_TELEOP = 9
    DOCK_ROBOT = 10
    UNDOCK_ROBOT = 11
    COMPUTE_AND_TRACK_ROUTE = 12
    FOLLOW_OBJECT = 13


class BasicNavigator(Node):
    def __init__(self, node_name='basic_navigator', namespace=''):
        super().__init__(node_name=node_name, namespace=namespace)
        from geometry_msgs.msg import PoseStamped, PoseWithCovarianceStamped
        from nav2_msgs.action import BackUp, ComputePathThroughPoses, ComputePathToPose, DriveOnHeading, FollowWaypoints, NavigateThroughPoses, NavigateToPose, Spin
        from nav2_msgs.srv import ClearEntireCostmap
        self.initial_pose = PoseStamped()
        self.initial_pose.header.frame_id = 'map'
        self._I = PoseWithCovarianceStamped
        self.goal_handle = None
        self.result_future = None
        self.feedback = None
        self.status = None
        self.last_action_error_code = 0
        self.last_action_error_msg = ''
        self.initial_pose_received = False
        self.nav_to_pose_client = ActionClient(self, NavigateToPose, 'navigate_to_pose')
        self.nav_through_poses_client = ActionClient(self, NavigateThroughPoses, 'navigate_through_poses')
        self.follow_waypoints_client = ActionClient(self, FollowWaypoints, 'follow_waypoints')
        self.compute_path_to_pose_client = ActionClient(self, ComputePathToPose, 'compute_path_to_pose')
        self.compute_path_through_poses_client = ActionClient(self, ComputePathThroughPoses, 'compute_path_through_poses')
        self.spin_client = ActionClient(self, Spin, 'spin')
        self.backup_client = ActionClient(self, BackUp, 'backup')
        self.drive_on_heading_client = ActionClient(self, DriveOnHeading, 'drive_on_heading')
        self.initial_pose_pub = self.create_publisher(PoseWithCovarianceStamped, 'initialpose', 10)
        self.localization_pose_sub = self.create_subscription(PoseWithCovarianceStamped, 'amcl_pose', self._amclPoseCallback, QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL))
        self.clear_costmap_global_srv = self.create_client(ClearEntireCostmap, 'global_costmap/clear_entirely_global_costmap')
        self.clear_costmap_local_srv = self.create_client(ClearEntireCostmap, 'local_costmap/clear_entirely_local_costmap')

    def destroyNode(self):
        self.destroy_node()

    def _amclPoseCallback(self, msg):
        self.initial_pose_received = True

    def _feedbackCallback(self, msg):
        self.feedback = msg.feedback

    def info(self, msg):
        self.get_logger().info(msg)

    def warn(self, msg):
        self.get_logger().warning(msg)

    def error(self, msg):
        self.get_logger().error(msg)

    def debug(self, msg):
        self.get_logger().debug(msg)

    def clearPreviousState(self):
        self.feedback = None
        self.last_action_error_code = 0
        self.last_action_error_msg = ''

    def setTaskError(self, error_code, error_msg):
        self.last_action_error_code = error_code
        self.last_action_error_msg = error_msg

    def getTaskError(self):
        return (self.last_action_error_code, self.last_action_error_msg)

    def setInitialPose(self, initial_pose):
        self.initial_pose_received = False
        self.initial_pose = initial_pose
        self._setInitialPose()

    def _setInitialPose(self):
        msg = self._I()
        msg.pose.pose = self.initial_pose.pose
        msg.header.frame_id = self.initial_pose.header.frame_id
        msg.header.stamp = self.initial_pose.header.stamp
        self.info('Publishing Initial Pose')
        self.initial_pose_pub.publish(msg)

    @_rt.blocking
    async def _waitForInitialPose(self):
        while not self.initial_pose_received:
            self.info('Setting initial pose')
            self._setInitialPose()
            self.info('Waiting for amcl_pose to be received')
            await rclpy.spin_once(self, timeout_sec=1.0)

    @_rt.blocking
    async def _waitForNodeToActivate(self, node_name):
        from lifecycle_msgs.srv import GetState
        self.debug(f'Waiting for {node_name} to become active..')
        client = self.create_client(GetState, f'{node_name}/get_state')
        while not await client.wait_for_service(timeout_sec=1.0):
            self.info(f'{node_name}/get_state service not available, waiting...')
        state = 'unknown'
        while state != 'active':
            future = client.call_async(GetState.Request())
            await rclpy.spin_until_future_complete(self, future)
            if future.result() is not None:
                state = future.result().current_state.label
            await _rt.sleep_ms(2000)

    @_rt.blocking
    async def waitUntilNav2Active(self, navigator='bt_navigator', localizer='amcl'):
        if localizer != 'robot_localization':
            await self._waitForNodeToActivate(localizer)
        if localizer == 'amcl':
            await self._waitForInitialPose()
        await self._waitForNodeToActivate(navigator)
        self.info('Nav2 is ready for use!')

    @_rt.blocking
    async def _send(self, client, what, goal, told, refused, task):
        self.clearPreviousState()
        while not await client.wait_for_server(timeout_sec=1.0):
            self.info(f"'{what}' action server not available, waiting...")
        self.info(told)
        f = client.send_goal_async(goal, self._feedbackCallback)
        await rclpy.spin_until_future_complete(self, f)
        self.goal_handle = f.result()
        if not self.goal_handle or not self.goal_handle.accepted:
            self.setTaskError(getattr(client._type.Result, 'UNKNOWN', 0), refused)
            self.error(refused)
            return None
        self.result_future = self.goal_handle.get_result_async()
        return task

    @_rt.blocking
    async def goToPose(self, pose, behavior_tree=''):
        from nav2_msgs.action import NavigateToPose
        g = NavigateToPose.Goal()
        g.pose = pose
        g.behavior_tree = behavior_tree
        p = pose.pose.position
        return await self._send(self.nav_to_pose_client, 'NavigateToPose', g, f'Navigating to goal: {p.x} {p.y}...', f'NavigateToPose goal to {p.x} {p.y} was rejected!', RunningTask.NAVIGATE_TO_POSE)

    @_rt.blocking
    async def goThroughPoses(self, poses, behavior_tree=''):
        from nav2_msgs.action import NavigateThroughPoses
        g = NavigateThroughPoses.Goal()
        if isinstance(poses, list):
            g.poses.header.frame_id = 'map'
            g.poses.header.stamp = self.get_clock().now().to_msg()
            g.poses.goals = poses
        else:
            g.poses = poses
        g.behavior_tree = behavior_tree
        n = len(g.poses.goals)
        return await self._send(self.nav_through_poses_client, 'NavigateThroughPoses', g, f'Navigating with {n} goals....', f'NavigateThroughPoses request with {n} poses was rejected!', RunningTask.NAVIGATE_THROUGH_POSES)

    @_rt.blocking
    async def followWaypoints(self, poses):
        from nav2_msgs.action import FollowWaypoints
        g = FollowWaypoints.Goal()
        g.poses = poses
        return await self._send(self.follow_waypoints_client, 'FollowWaypoints', g, f'Following {len(poses)} goals....', f'Following {len(poses)} waypoints request was rejected!', RunningTask.FOLLOW_WAYPOINTS)

    @_rt.blocking
    async def spin(self, spin_dist=1.57, time_allowance=10, disable_collision_checks=False):
        from nav2_msgs.action import Spin
        g = Spin.Goal()
        g.target_yaw = float(spin_dist)
        g.time_allowance = Duration(seconds=time_allowance).to_msg()
        return await self._send(self.spin_client, 'Spin', g, f'Spinning to angle {g.target_yaw}....', 'Spin request was rejected!', RunningTask.SPIN)

    @_rt.blocking
    async def backup(self, backup_dist=0.15, backup_speed=0.025, time_allowance=10, disable_collision_checks=False):
        from nav2_msgs.action import BackUp
        g = BackUp.Goal()
        g.target.x = float(backup_dist)
        g.speed = backup_speed
        g.time_allowance = Duration(seconds=time_allowance).to_msg()
        g.disable_collision_checks = disable_collision_checks
        return await self._send(self.backup_client, 'Backup', g, f'Backing up {g.target.x} m at {g.speed} m/s....', 'Backup request was rejected!', RunningTask.BACKUP)

    @_rt.blocking
    async def driveOnHeading(self, dist=0.15, speed=0.025, time_allowance=10, disable_collision_checks=False):
        from nav2_msgs.action import DriveOnHeading
        g = DriveOnHeading.Goal()
        g.target.x = float(dist)
        g.speed = speed
        g.time_allowance = Duration(seconds=time_allowance).to_msg()
        g.disable_collision_checks = disable_collision_checks
        return await self._send(self.drive_on_heading_client, 'DriveOnHeading', g, f'Drive {g.target.x} m on heading at {g.speed} m/s....', 'Drive On Heading request was rejected!', RunningTask.DRIVE_ON_HEADING)

    @_rt.blocking
    async def cancelTask(self):
        self.info('Canceling current task.')
        if self.result_future:
            if self.goal_handle is not None:
                await rclpy.spin_until_future_complete(self, self.goal_handle.cancel_goal_async())
            else:
                self.error('Cancel task failed, goal handle is None')
                self.setTaskError(0, 'Cancel task failed, goal handle is None')
                return
        self.clearPreviousState()

    @_rt.blocking
    async def isTaskComplete(self, task=RunningTask.NONE):
        if task is None:
            self.error('Task is None, cannot check for completion')
            return False
        if not self.result_future:
            return True
        await rclpy.spin_until_future_complete(self, self.result_future, timeout_sec=0.10)
        r = self.result_future.result()
        if not r:
            return False
        self.status = r.status
        if self.status != GoalStatus.STATUS_SUCCEEDED:
            self.setTaskError(getattr(r.result, 'error_code', 0), getattr(r.result, 'error_msg', ''))
        return True

    def getFeedback(self, task=RunningTask.NONE):
        return self.feedback

    def getResult(self):
        return {GoalStatus.STATUS_SUCCEEDED: TaskResult.SUCCEEDED, GoalStatus.STATUS_ABORTED: TaskResult.FAILED, GoalStatus.STATUS_CANCELED: TaskResult.CANCELED}.get(self.status, TaskResult.UNKNOWN)

    @_rt.blocking
    async def _path(self, client, what, goal):
        self.clearPreviousState()
        while not await client.wait_for_server(timeout_sec=1.0):
            self.info(f"'{what}' action server not available, waiting...")
        self.info('Getting path...')
        f = client.send_goal_async(goal)
        await rclpy.spin_until_future_complete(self, f)
        self.goal_handle = f.result()
        if not self.goal_handle or not self.goal_handle.accepted:
            self.error('Get path was rejected!')
            self.status = GoalStatus.STATUS_UNKNOWN
            return None
        self.result_future = self.goal_handle.get_result_async()
        await rclpy.spin_until_future_complete(self, self.result_future)
        self.status = self.result_future.result().status
        r = self.result_future.result().result
        if self.status == GoalStatus.STATUS_SUCCEEDED:
            return r.path
        self.setTaskError(r.error_code, r.error_msg)
        self.warn(f'Getting path failed with status code:{self.status} error code:{r.error_code} error msg:{r.error_msg}')
        return None

    @_rt.blocking
    async def getPath(self, start, goal, planner_id='', use_start=False):
        from nav2_msgs.action import ComputePathToPose
        g = ComputePathToPose.Goal()
        g.start, g.goal, g.planner_id, g.use_start = start, goal, planner_id, use_start
        return await self._path(self.compute_path_to_pose_client, 'ComputePathToPose', g)

    @_rt.blocking
    async def getPathThroughPoses(self, start, goals, planner_id='', use_start=False):
        from nav2_msgs.action import ComputePathThroughPoses
        g = ComputePathThroughPoses.Goal()
        g.start, g.planner_id, g.use_start = start, planner_id, use_start
        g.goals.header.frame_id = 'map'
        g.goals.header.stamp = self.get_clock().now().to_msg()
        g.goals.goals = goals
        return await self._path(self.compute_path_through_poses_client, 'ComputePathThroughPoses', g)

    @_rt.blocking
    async def clearLocalCostmap(self):
        await self._clear(self.clear_costmap_local_srv, 'local')

    @_rt.blocking
    async def clearGlobalCostmap(self):
        await self._clear(self.clear_costmap_global_srv, 'global')

    @_rt.blocking
    async def _clear(self, client, which):
        while not await client.wait_for_service(timeout_sec=1.0):
            self.info(f'Clear {which} costmaps service not available, waiting...')
        await rclpy.spin_until_future_complete(self, client.call_async(client.srv_type.Request()))

    @_rt.blocking
    async def clearAllCostmaps(self):
        await self.clearLocalCostmap()
        await self.clearGlobalCostmap()

    def lifecycleStartup(self):
        self.info('Starting up lifecycle nodes based on lifecycle_manager.')

    def lifecycleShutdown(self):
        self.info('Shutting down lifecycle nodes based on lifecycle_manager.')
#=== moveit/__init__.py
"""MoveIt 2 for Python, for the arm of the lab. Same names as in moveit_py."""
#=== moveit/_lab.py
import copy
import math
import random
import n2r_rt as _rt
import n2r_msgs as _msgs

ARM = ['pan_joint', 'shoulder_joint', 'elbow_joint', 'forearm_joint', 'wrist_joint', 'hand_joint']
FINGER = 'left_finger_joint'
GROUPS = {'arm': ARM, 'hand': [FINGER]}
LIMITS = {'pan_joint': (-2.9, 2.9), 'shoulder_joint': (-1.9, 1.9), 'elbow_joint': (-2.5, 2.5), 'forearm_joint': (-2.9, 2.9), 'wrist_joint': (-2.0, 2.0), 'hand_joint': (-2.9, 2.9), FINGER: (0.0, 0.04)}
STATES = {'arm': {'home': [0, -1.1, 2.2, 0, 0.9, 0], 'up': [0] * 6, 'ready': [0, -0.35, 1.55, 0, 0.37, 0], 'down': [0, 0.1, 1.5, 0, 1.54, 0]}, 'hand': {'open': [0.04], 'closed': [0.0]}}


def mul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz)


def rot(q, v):
    x, y, z, _ = mul(mul(q, (*v, 0.0)), (-q[0], -q[1], -q[2], q[3]))
    return x, y, z


def links(q):
    """Position and orientation of every link, seen from the world."""
    out, p, r = {'world': ((0.0, 0.0, 0.0), (0.0, 0.0, 0.0, 1.0)), 'base_link': ((0.0, 0.0, 0.0), (0.0, 0.0, 0.0, 1.0))}, (0.0, 0.0, 0.0), (0.0, 0.0, 0.0, 1.0)

    def go(name, off, axis=None, angle=0.0):
        nonlocal p, r
        d = rot(r, off)
        p = tuple(a + b for a, b in zip(p, d))
        if axis is not None:
            s = math.sin(angle / 2)
            r = mul(r, (axis[0] * s, axis[1] * s, axis[2] * s, math.cos(angle / 2)))
        out[name] = (p, r)
    Y, Z = (0, 1, 0), (0, 0, 1)
    go('shoulder_link', (0, 0, 0.08), Z, q[0])
    go('upper_arm_link', (0, 0, 0.08), Y, q[1])
    go('forearm_link', (0, 0, 0.30), Y, q[2])
    go('wrist_roll_link', (0, 0, 0.16), Z, q[3])
    go('wrist_link', (0, 0, 0.09), Y, q[4])
    go('hand_link', (0, 0, 0.06), Z, q[5])
    hand = out['hand_link']
    for name, off in (('tool_link', (0, 0, 0.08)), ('left_finger_link', (0, 0.008 + q[6], 0.03)), ('right_finger_link', (0, -0.008 - q[6], 0.03))):
        d = rot(hand[1], off)
        out[name] = (tuple(a + b for a, b in zip(hand[0], d)), hand[1])
    return out


def group(name):
    if name not in GROUPS:
        raise RuntimeError(f"Could not find joint model group '{name}'.")
    return GROUPS[name]


class JointModelGroup:
    """A named set of joints."""
    def __init__(self, name):
        self.name = name
        self.joint_model_names = list(GROUPS[name])
        self.active_joint_model_names = list(GROUPS[name])
        self.link_model_names = ['tool_link'] if name == 'arm' else ['left_finger_link', 'right_finger_link']
        self.eef_name = 'gripper'
        self.active_joint_model_bounds = [LIMITS[j] for j in GROUPS[name]]


class RobotModel:
    """What the arm consists of."""
    name = 'reach'
    model_frame = 'world'
    root_joint_name = 'base_joint'
    joint_model_group_names = ['arm', 'hand']
    end_effectors = ['gripper']

    @property
    def joint_model_groups(self):
        return [JointModelGroup(n) for n in GROUPS]

    def get_joint_model_group(self, joint_model_group_name):
        return JointModelGroup(joint_model_group_name) if joint_model_group_name in GROUPS else None

    def has_joint_model_group(self, joint_model_group_name):
        return joint_model_group_name in GROUPS


class RobotState:
    """One position of all joints."""
    def __init__(self, robot_model):
        self.robot_model = robot_model
        self._q = [0.0] * 7
        self.dirty = False
        self._lab = None

    @property
    def joint_positions(self):
        return dict(zip(ARM + [FINGER], self._q))

    @joint_positions.setter
    def joint_positions(self, values):
        for k, v in dict(values).items():
            if k not in LIMITS:
                raise RuntimeError(f"Variable '{k}' is not known to model 'reach'")
            self._q[(ARM + [FINGER]).index(k)] = float(v)

    joint_velocities = property(lambda self: dict.fromkeys(ARM + [FINGER], 0.0))

    def update(self, force=False, type='all'):
        self.dirty = False

    def get_joint_group_positions(self, joint_model_group_name):
        import array
        try:
            import numpy
            pack = numpy.array
        except ImportError:
            def pack(v):
                return array.array('d', v)
        group(joint_model_group_name)
        return pack(self._q[:6] if joint_model_group_name == 'arm' else self._q[6:])

    def set_joint_group_positions(self, joint_model_group_name, position_values):
        v = [float(x) for x in position_values]
        if len(v) != len(group(joint_model_group_name)):
            raise RuntimeError(f"Provided position values do not match the group's joint count: {len(v)} != {len(GROUPS[joint_model_group_name])}")
        if joint_model_group_name == 'arm':
            self._q[:6] = v
        else:
            self._q[6:] = v
        self.dirty = True

    set_joint_group_active_positions = set_joint_group_positions

    def set_to_default_values(self, joint_model_group=None, name=None):
        if name is None:
            self._q = [0.0] * 7
            return True
        g = joint_model_group if isinstance(joint_model_group, str) else joint_model_group.name
        v = STATES.get(g, {}).get(name)
        if v is None:
            return False
        self.set_joint_group_positions(g, v)
        return True

    def set_to_random_positions(self, joint_model_group=None):
        self._q[:6] = [random.uniform(*LIMITS[j]) for j in ARM]

    def get_pose(self, link_name):
        from geometry_msgs.msg import Pose
        t = links(self._q).get(link_name)
        if t is None:
            raise RuntimeError(f"Link '{link_name}' not found in model 'reach'")
        p = Pose()
        p.position.x, p.position.y, p.position.z = t[0]
        p.orientation.x, p.orientation.y, p.orientation.z, p.orientation.w = t[1]
        return p

    def _matrix(self, name):
        t = links(self._q).get(name)
        if t is None:
            raise RuntimeError(f"Frame '{name}' not found in model 'reach'")
        c = [rot(t[1], e) for e in ((1, 0, 0), (0, 1, 0), (0, 0, 1))]
        rows = [[c[0][i], c[1][i], c[2][i], t[0][i]] for i in range(3)] + [[0.0, 0.0, 0.0, 1.0]]
        try:
            import numpy
            return numpy.array(rows)
        except ImportError:
            return rows

    def get_frame_transform(self, frame_id):
        return self._matrix(frame_id)

    def get_global_link_transform(self, link_name):
        return self._matrix(link_name)

    @_rt.blocking
    async def set_from_ik(self, joint_model_group_name, geometry_pose, tip_name, timeout=0.0):
        group(joint_model_group_name)
        if self._lab is None:
            self._lab = _last[0]
        q = await _rt.ask('moveit', m=self._lab, call='ik', pose=_msgs.to_wire(geometry_pose), link=tip_name, seed=self._q)
        if not q:
            return False
        self._q[:6] = q
        return True

    def __copy__(self):
        s = RobotState(self.robot_model)
        s._q = list(self._q)
        s._lab = self._lab
        return s

    def __deepcopy__(self, memo=None):
        return self.__copy__()


_last = [None]


class RobotTrajectory:
    """Positions of the joints over time."""
    def __init__(self, robot_model=None, names=(), points=()):
        self.robot_model = robot_model
        self._names = list(names)
        self._points = [list(p) for p in points]

    joint_model_group_name = property(lambda self: 'hand' if self._names == [FINGER] else 'arm')
    duration = property(lambda self: self._points[-1][0] if self._points else 0.0)
    average_segment_duration = property(lambda self: self.duration / max(1, len(self._points) - 1))

    def __len__(self):
        return len(self._points)

    def __getitem__(self, i):
        s = RobotState(self.robot_model)
        for n, v in zip(self._names, self._points[i][1]):
            s._q[(ARM + [FINGER]).index(n)] = v
        return s

    def __iter__(self):
        return ((self[i], self._points[i][0] - (self._points[i - 1][0] if i else 0.0)) for i in range(len(self)))

    def __reverse__(self):
        end = self.duration
        self._points = [[end - t, q, [-x for x in v]] for t, q, v in reversed(self._points)]
        return self

    def get_waypoint_durations(self):
        return [t - (self._points[i - 1][0] if i else 0.0) for i, (t, _, _) in enumerate(self._points)]

    def unwind(self):
        return self

    def get_robot_trajectory_msg(self, joint_filter=()):
        from moveit_msgs.msg import RobotTrajectory as Msg
        from trajectory_msgs.msg import JointTrajectoryPoint
        m = Msg()
        m.joint_trajectory.header.frame_id = 'world'
        m.joint_trajectory.joint_names = list(self._names)
        for t, q, v in self._points:
            p = JointTrajectoryPoint(positions=[float(x) for x in q], velocities=[float(x) for x in v])
            p.time_from_start.sec = int(t)
            p.time_from_start.nanosec = round((t % 1) * 1e9)
            m.joint_trajectory.points.append(p)
        return m


class MotionPlanResponse:
    """The answer to a request: true when a way was found."""
    def __init__(self, model, r, start):
        from moveit_msgs.msg import MoveItErrorCodes
        self.trajectory = RobotTrajectory(model, r['names'], r['points']) if r['ok'] else None
        self.planning_time = r['time']
        self.error_code = MoveItErrorCodes(val=int(r['code']))
        self.start_state = start
        self.planner_id = ''

    def __bool__(self):
        return self.error_code.val == 1


class PlanRequestParameters:
    """Which planner to use, and how fast to move. Read from the settings under `ns`."""
    def __init__(self, moveit_cpp, ns):
        c = moveit_cpp._config.get(ns, {}) if ns else {}
        c = c.get('plan_request_params', {}) if ns else moveit_cpp._config.get('plan_request_params', {})
        if ns and not c:
            _rt.cur.warned = True
        self.planner_id = c.get('planner_id', '')
        self.planning_pipeline = c.get('planning_pipeline', 'ompl')
        self.planning_attempts = c.get('planning_attempts', 1)
        self.planning_time = c.get('planning_time', 1.0)
        self.max_velocity_scaling_factor = c.get('max_velocity_scaling_factor', 1.0)
        self.max_acceleration_scaling_factor = c.get('max_acceleration_scaling_factor', 1.0)


class MultiPipelinePlanRequestParameters:
    def __init__(self, moveit_cpp, planning_pipeline_names):
        self.multi_plan_request_parameters = [PlanRequestParameters(moveit_cpp, n) for n in planning_pipeline_names]


class PlanningComponent:
    """Plans for one group of joints."""
    def __init__(self, joint_model_group_name, moveit_py_instance):
        self._lab = moveit_py_instance
        self.planning_group_name = joint_model_group_name
        self.named_target_states = list(STATES.get(joint_model_group_name, {}))
        self._start = None
        self._goal = None
        if joint_model_group_name not in GROUPS:
            moveit_py_instance._log('error', f"Could not find joint model group '{joint_model_group_name}'.")
            raise RuntimeError(f"Could not find joint model group '{joint_model_group_name}'.")

    def get_named_target_state_values(self, name):
        v = STATES[self.planning_group_name].get(name)
        return dict(zip(GROUPS[self.planning_group_name], v)) if v is not None else {}

    def set_start_state_to_current_state(self):
        self._start = None
        return True

    def set_start_state(self, configuration_name=None, robot_state=None):
        if configuration_name is not None and robot_state is not None:
            raise ValueError('Cannot specify both configuration name and robot state')
        if configuration_name is None and robot_state is None:
            raise ValueError('Must specify at least one argument')
        if robot_state is not None:
            self._start = list(robot_state._q)
            return True
        v = STATES[self.planning_group_name].get(configuration_name)
        if v is None:
            self._lab._log('error', f"No predefined joint state found for target name '{configuration_name}'")
            return False
        q = list(self._lab._q)
        q[slice(0, 6) if self.planning_group_name == 'arm' else slice(6, 7)] = [float(x) for x in v]
        self._start = q
        return True

    def get_start_state(self):
        s = RobotState(self._lab._model)
        s._q = list(self._start or self._lab._q)
        return s

    def set_goal_state(self, configuration_name=None, robot_state=None, pose_stamped_msg=None, pose_link=None, motion_plan_constraints=None):
        given = [('configuration name', configuration_name), ('robot state', robot_state), ('pose msg', pose_stamped_msg), ('motion plan constraints', motion_plan_constraints)]
        have = [n for n, v in given if v is not None]
        if len(have) > 1:
            raise ValueError(f'Cannot specify both {have[0]} and {have[1]}')
        if (pose_stamped_msg is None) != (pose_link is None):
            raise ValueError('Must specify both message and corresponding link')
        if not have:
            raise ValueError('Must specify at least one argument')
        self._goal = None
        if configuration_name is not None:
            if configuration_name not in STATES[self.planning_group_name]:
                self._lab._log('error', f"No predefined joint state found for target name '{configuration_name}'")
                return False
            self._goal = {'name': configuration_name}
        elif robot_state is not None:
            self._goal = {'joints': robot_state._q[:6] if self.planning_group_name == 'arm' else robot_state._q[6:]}
        elif pose_stamped_msg is not None:
            from geometry_msgs.msg import PoseStamped
            if not isinstance(pose_stamped_msg, PoseStamped):
                raise TypeError('set_goal_state(): incompatible function arguments. pose_stamped_msg must be a geometry_msgs.msg.PoseStamped')
            f = pose_stamped_msg.header.frame_id
            pose = _msgs.to_wire(pose_stamped_msg.pose)
            if f not in ('', 'world', 'base_link'):
                at = links(self._lab._q).get(f)
                if at is None:
                    self._lab._log('error', f'Unknown frame: {f}')
                    return False
                p, o = pose['position'], pose['orientation']
                d = rot(at[1], (p['x'], p['y'], p['z']))
                r = mul(at[1], (o['x'], o['y'], o['z'], o['w']))
                pose = {'position': dict(zip('xyz', (a + b for a, b in zip(at[0], d)))), 'orientation': dict(zip('xyzw', r))}
            self._goal = {'pose': pose, 'link': pose_link}
        else:
            c = motion_plan_constraints[0]
            if c.joint_constraints:
                v = {j.joint_name: j.position for j in c.joint_constraints}
                self._goal = {'joints': [v.get(n, 0.0) for n in GROUPS[self.planning_group_name]]}
            elif c.position_constraints:
                p = c.position_constraints[0]
                pose = {'position': _msgs.to_wire(p.constraint_region.primitive_poses[0].position), 'orientation': _msgs.to_wire(c.orientation_constraints[0].orientation) if c.orientation_constraints else {'x': 0.0, 'y': 0.0, 'z': 0.0, 'w': 1.0}}
                self._goal = {'pose': pose, 'link': p.link_name}
        return True

    @_rt.blocking
    async def plan(self, single_plan_parameters=None, multi_plan_parameters=None, planning_scene=None, solution_selection_function=None, stopping_criterion_callback=None):
        if single_plan_parameters is not None and multi_plan_parameters is not None:
            raise ValueError('Cannot specify both single and multi plan parameters')
        if self._goal is None:
            self._lab._log('error', 'No goal constraints set for planning request')
            return MotionPlanResponse(self._lab._model, {'ok': False, 'code': -16, 'time': 0.0}, None)
        todo = [single_plan_parameters or PlanRequestParameters(self._lab, '')] if multi_plan_parameters is None else multi_plan_parameters.multi_plan_request_parameters
        best = None
        for c in todo:
            r = await _rt.ask('moveit', m=self._lab._id, call='plan', group=self.planning_group_name, start=self._start, goal=self._goal, pipeline=c.planning_pipeline, planner=c.planner_id, v=c.max_velocity_scaling_factor, a=c.max_acceleration_scaling_factor)
            a = MotionPlanResponse(self._lab._model, r, self.get_start_state())
            a.planner_id = c.planner_id
            if best is None or (a and (not best or a.trajectory.duration < best.trajectory.duration)):
                best = a
        return best

    def set_path_constraints(self, path_constraints):
        self._lab._log('warn', 'Path constraints are not part of this lab')
        return False

    def set_workspace(self, *corners):
        pass

    unset_workspace = set_workspace


class ExecutionStatus:
    def __init__(self, name):
        self.status = name

    def __bool__(self):
        return self.status == 'SUCCEEDED'


class AllowedCollisionMatrix:
    """Pairs that may touch without being a collision."""
    def __init__(self, lab):
        self._lab = lab
        self._m = {}

    def set_entry(self, name1, name2, allowed):
        self._m[frozenset((name1, name2))] = bool(allowed)
        _rt.post('ask', id=0, what='moveit', m=self._lab._id, call='allow', a=name1, b=name2, v=bool(allowed))

    def get_entry(self, name1, name2):
        v = self._m.get(frozenset((name1, name2)))
        return (v is not None, v)

    def remove_entry(self, name1, name2):
        self._m.pop(frozenset((name1, name2)), None)
        _rt.post('ask', id=0, what='moveit', m=self._lab._id, call='allow', a=name1, b=name2, v=False)

    def clear(self):
        self._m.clear()


class PlanningScene:
    """The robot and everything it knows about."""
    name = '(noname)'
    planning_frame = 'world'

    def __init__(self, lab, write):
        self._lab = lab
        self._write = write
        self.robot_model = lab._model
        self.current_state = RobotState(lab._model)
        self.current_state._q = list(lab._q)
        self.current_state._lab = lab._id
        self.allowed_collision_matrix = lab._acm

    def _send(self, call, **kw):
        if not self._write:
            raise RuntimeError('this scene is open for reading only. Use planning_scene_monitor.read_write() to change it')
        _rt.post('ask', id=0, what='moveit', m=self._lab._id, call=call, **kw)

    def apply_collision_object(self, collision_object_msg, color_msg=None):
        from moveit_msgs.msg import CollisionObject
        if not isinstance(collision_object_msg, CollisionObject):
            raise TypeError('apply_collision_object(): incompatible function arguments. It needs a moveit_msgs.msg.CollisionObject')
        self._send('apply', object=_msgs.to_wire(collision_object_msg))
        return True

    def process_attached_collision_object(self, object):
        from moveit_msgs.msg import AttachedCollisionObject
        if not isinstance(object, AttachedCollisionObject):
            raise TypeError('process_attached_collision_object(): incompatible function arguments. It needs a moveit_msgs.msg.AttachedCollisionObject')
        self._send('attach', object=_msgs.to_wire(object))
        return True

    def remove_all_collision_objects(self):
        self._send('clear')

    def get_frame_transform(self, frame_id):
        return self.current_state._matrix(frame_id)

    def knows_frame_transform(self, frame_id):
        return frame_id in links(self._lab._q)

    @_rt.blocking
    async def is_state_colliding(self, robot_state=None, joint_model_group_name=None, verbose=False):
        if isinstance(robot_state, str):
            robot_state, joint_model_group_name = None, robot_state
        pairs = await _rt.ask('moveit', m=self._lab._id, call='touching', q=(robot_state or self.current_state)._q)
        if verbose:
            for a, b in pairs:
                self._lab._log('info', f"Found a contact between '{a}' and '{b}', which constitutes a collision.")
        return bool(pairs)

    @_rt.blocking
    async def is_state_valid(self, robot_state, joint_model_group_name='arm', verbose=False):
        return not await self.is_state_colliding(robot_state, joint_model_group_name, verbose) and all(LIMITS[j][0] <= x <= LIMITS[j][1] for j, x in zip(ARM, robot_state._q))

    @_rt.blocking
    async def is_path_valid(self, trajectory, joint_model_group_name='arm', verbose=False):
        for s in [trajectory[i] for i in range(len(trajectory))]:
            s._q[6] = self._lab._q[6]
            if await self.is_state_colliding(s, joint_model_group_name, verbose):
                return False
        return True


class _Locked:
    def __init__(self, lab, write):
        self._make = lambda: PlanningScene(lab, write)

    def __enter__(self):
        return self._make()

    def __exit__(self, *e):
        return False


class PlanningSceneMonitor:
    name = 'planning_scene_monitor'

    def __init__(self, lab):
        self._lab = lab

    def read_only(self):
        return _Locked(self._lab, False)

    def read_write(self):
        return _Locked(self._lab, True)

    def process_collision_object(self, collision_object_msg, color_msg=None):
        return PlanningScene(self._lab, True).apply_collision_object(collision_object_msg)

    def process_attached_collision_object(self, attached_collision_object_msg):
        return PlanningScene(self._lab, True).process_attached_collision_object(attached_collision_object_msg)

    def update_frame_transforms(self):
        pass

    def start_scene_monitor(self, *a):
        pass

    stop_scene_monitor = start_state_monitor = stop_state_monitor = request_planning_scene_state = clear_octomap = start_scene_monitor

    @_rt.blocking
    async def wait_for_current_robot_state(self, time=None, wait_time=1.0):
        await _rt.sleep_ms(60)
        return True


class MoveItPy:
    """Everything MoveIt needs, inside your own program."""
    def __init__(self, *a, **k):
        raise RuntimeError('internal error: MoveItPy must be constructed by the lab')

    async def __ainit__(self, node_name='moveit_py', name_space='', launch_params_filepaths=None, config_dict=None, provide_planning_service=True, remappings=None):
        given = {}
        for p in _rt.cur.rosargs.get('params') or []:
            d, parts = given, p['name'].split('.')
            for k in parts[:-1]:
                d = d.setdefault(k, {})
            d[parts[-1]] = p['value'].get('v')
        self._config = config_dict if config_dict is not None else given
        self._node_name = node_name
        self._model = RobotModel()
        self._acm = AllowedCollisionMatrix(self)
        self._q = [0.0] * 7
        self._id = _rt.new_id()
        _last[0] = self._id
        for t in ('Initialize rclcpp', 'Initialize node parameters', 'Initialize node and executor', 'Spin separate thread'):
            self._log('info', t)
        if not self._config.get('robot_description'):
            self._log('error', 'Could not find parameter robot_description and did not receive robot_description via std_msgs::msg::String subscription within 10.000000 seconds.')
            self._log('fatal', 'Unable to configure planning scene monitor')
            raise RuntimeError('Unable to configure planning scene monitor')
        if not self._config.get('planning_pipelines', {}).get('pipeline_names'):
            self._log('error', 'Failed to load any planning pipelines.')
            raise RuntimeError('Failed to load planning pipelines from parameter server')
        _rt.cur.entities[self._id] = self
        if not await _rt.ask('moveit', m=self._id, call='open', name=node_name, ns=name_space):
            raise RuntimeError('Unable to configure planning scene monitor')

    def _on(self, kind, m):
        self._q = [float(x) for x in m['q']]

    def _log(self, level, text):
        _rt.post('log', level=level, name='moveit_py.cpp_initializer' if text.startswith(('Init', 'Spin')) else f'{self._node_name}.moveit', text=text)

    def get_planning_component(self, planning_component_name):
        return PlanningComponent(planning_component_name, self)

    def get_planning_scene_monitor(self):
        return PlanningSceneMonitor(self)

    def get_robot_model(self):
        return self._model

    def get_trajectory_execution_manager(self):
        return self

    @_rt.blocking
    async def execute(self, robot_trajectory, controllers=()):
        if robot_trajectory is None:
            self._log('error', 'Robot trajectory is undefined')
            return ExecutionStatus('ABORTED')
        r = await _rt.ask('moveit', m=self._id, call='execute', group=robot_trajectory.joint_model_group_name, names=robot_trajectory._names, points=robot_trajectory._points)
        return ExecutionStatus(r['name'])

    def shutdown(self):
        pass
#=== moveit/planning.py
from moveit._lab import MoveItPy, MultiPipelinePlanRequestParameters, PlanRequestParameters, PlanningComponent, PlanningSceneMonitor
#=== moveit/core/__init__.py
#=== moveit/core/robot_state.py
from moveit._lab import RobotState


def robotStateToRobotStateMsg(state, copy_attached_bodies=True):
    from moveit_msgs.msg import RobotState as Msg
    m = Msg()
    m.joint_state.name = list(state.joint_positions)
    m.joint_state.position = [float(x) for x in state.joint_positions.values()]
    return m
#=== moveit/core/robot_model.py
from moveit._lab import JointModelGroup, RobotModel
#=== moveit/core/robot_trajectory.py
from moveit._lab import RobotTrajectory
#=== moveit/core/planning_scene.py
from moveit._lab import PlanningScene
#=== moveit/core/planning_interface.py
from moveit._lab import MotionPlanResponse
#=== moveit/core/collision_detection.py
from moveit._lab import AllowedCollisionMatrix
#=== moveit/core/kinematic_constraints.py
from moveit._lab import GROUPS


def construct_joint_constraint(robot_state, joint_model_group, tolerance=0.01):
    from moveit_msgs.msg import Constraints, JointConstraint
    v = robot_state.joint_positions
    return Constraints(joint_constraints=[JointConstraint(joint_name=n, position=float(v[n]), tolerance_above=tolerance, tolerance_below=tolerance, weight=1.0) for n in GROUPS[joint_model_group.name]])


def construct_link_constraint(link_name, source_frame, cartesian_position=None, cartesian_position_tolerance=None, orientation=None, orientation_tolerance=None):
    from geometry_msgs.msg import Pose
    from moveit_msgs.msg import Constraints, OrientationConstraint, PositionConstraint
    from shape_msgs.msg import SolidPrimitive
    c = Constraints()
    if cartesian_position is not None:
        p = PositionConstraint(link_name=link_name, weight=1.0)
        p.header.frame_id = source_frame
        at = Pose()
        at.position.x, at.position.y, at.position.z = (float(x) for x in cartesian_position)
        p.constraint_region.primitive_poses.append(at)
        p.constraint_region.primitives.append(SolidPrimitive(type=SolidPrimitive.SPHERE, dimensions=[float(cartesian_position_tolerance or 0.001)]))
        c.position_constraints.append(p)
    if orientation is not None:
        o = OrientationConstraint(link_name=link_name, weight=1.0)
        o.header.frame_id = source_frame
        o.orientation.x, o.orientation.y, o.orientation.z, o.orientation.w = (float(x) for x in orientation)
        c.orientation_constraints.append(o)
    return c
#=== moveit_configs_utils/__init__.py
"""Collects the files of a MoveIt configuration package."""
import copy
import os


class MoveItConfigs:
    def __init__(self, path):
        self.package_path = path
        for k in ('robot_description', 'robot_description_semantic', 'robot_description_kinematics', 'planning_pipelines', 'trajectory_execution', 'planning_scene_monitor', 'sensors_3d', 'joint_limits', 'moveit_cpp', 'pilz_cartesian_limits'):
            setattr(self, k, {})

    def to_dict(self):
        out = {}
        for k in ('robot_description', 'robot_description_semantic', 'robot_description_kinematics', 'planning_pipelines', 'trajectory_execution', 'planning_scene_monitor', 'sensors_3d', 'joint_limits', 'moveit_cpp'):
            out.update(copy.deepcopy(getattr(self, k)))
        return out


class MoveItConfigsBuilder:
    def __init__(self, robot_name, robot_description='robot_description', package_name=None):
        from ament_index_python.packages import get_package_share_directory
        import n2r_rt
        self._name = robot_name
        self._path = str(get_package_share_directory(package_name or f'{robot_name}_moveit_config'))
        self._files = n2r_rt.cur.packages.get(package_name or f'{robot_name}_moveit_config', {}).get('files', {})
        self._c = MoveItConfigs(self._path)

    def _yaml(self, file):
        f = str(file) if str(file).startswith('/') else f'{self._path}/{file}'
        if f in self._files:
            return copy.deepcopy(self._files[f])
        if os.path.isfile(f):
            import json
            raise RuntimeError(f'the lab can only read the settings of installed MoveIt packages, not {f}')
        raise RuntimeError(f"File {f} doesn't exist")

    def robot_description(self, file_path=None, mappings=None):
        self._c.robot_description = {'robot_description': '<robot name="reach"/>'}
        return self

    def robot_description_semantic(self, file_path=None, mappings=None):
        self._c.robot_description_semantic = {'robot_description_semantic': '<robot name="reach"/>'}
        return self

    def robot_description_kinematics(self, file_path=None):
        self._c.robot_description_kinematics = {'robot_description_kinematics': self._yaml(file_path or 'config/kinematics.yaml')}
        return self

    def joint_limits(self, file_path=None):
        self._c.joint_limits = {'robot_description_planning': self._yaml(file_path or 'config/joint_limits.yaml')}
        return self

    def moveit_cpp(self, file_path=None):
        self._c.moveit_cpp = self._yaml(file_path or 'config/moveit_cpp.yaml')
        return self

    def trajectory_execution(self, file_path=None, moveit_manage_controllers=True):
        self._c.trajectory_execution = {'moveit_manage_controllers': moveit_manage_controllers, **self._yaml(file_path or 'config/moveit_controllers.yaml')}
        return self

    def planning_scene_monitor(self, **kw):
        self._c.planning_scene_monitor = {k: bool(v) for k, v in kw.items()}
        return self

    def planning_pipelines(self, default_planning_pipeline=None, pipelines=None, load_all=True):
        self._c.planning_pipelines = {'planning_pipelines': list(pipelines or ['ompl', 'pilz_industrial_motion_planner']), 'default_planning_pipeline': default_planning_pipeline or 'ompl'}
        return self

    def pilz_cartesian_limits(self, file_path=None):
        self._c.pilz_cartesian_limits = {'robot_description_planning': self._yaml(file_path or 'config/pilz_cartesian_limits.yaml')}
        return self

    def sensors_3d(self, file_path=None):
        return self

    def to_moveit_configs(self):
        c = self._c
        for k in ('robot_description', 'robot_description_semantic', 'robot_description_kinematics', 'planning_pipelines', 'trajectory_execution', 'joint_limits', 'pilz_cartesian_limits'):
            if not getattr(c, k):
                getattr(self, k)()
        if not c.planning_scene_monitor:
            self.planning_scene_monitor(publish_planning_scene=True, publish_geometry_updates=True, publish_state_updates=True, publish_transforms_updates=True)
        return c

    def to_dict(self):
        return self.to_moveit_configs().to_dict()
#=== ament_index_python/__init__.py
from ament_index_python.packages import PackageNotFoundError, get_package_prefix, get_package_share_directory, get_package_share_path  # noqa: F401
#=== ament_index_python/packages.py
import pathlib

import n2r_rt as _rt


class PackageNotFoundError(KeyError):
    def __str__(self):
        return f"\"package '{self.args[0]}' not found, searching: {_rt.cur.prefixes}\""


def get_package_share_directory(package_name, print_warning=True):
    try:
        return _rt.cur.packages[package_name]['share']
    except KeyError:
        raise PackageNotFoundError(package_name) from None


def get_package_prefix(package_name):
    try:
        return _rt.cur.packages[package_name]['prefix']
    except KeyError:
        raise PackageNotFoundError(package_name) from None


def get_package_share_path(package_name):
    return pathlib.Path(get_package_share_directory(package_name))


def get_packages_with_prefixes():
    return {k: v['prefix'] for k, v in _rt.cur.packages.items()}
#=== launch/__init__.py
from launch.core import LaunchContext, LaunchDescription, LaunchDescriptionSource, LaunchService, Substitution, sub  # noqa: F401
from launch import actions, conditions, substitutions  # noqa: F401,E402
#=== launch/core.py
_ref = 0


class Substitution:
    def ir(self):
        raise NotImplementedError

    def perform(self, context):
        return resolve(self.ir(), context)


class LaunchContext:
    def __init__(self, conf=None):
        self.launch_configurations = dict(conf or {})


def resolve(v, ctx):
    import os
    if isinstance(v, list):
        return ''.join(resolve(x, ctx) for x in v)
    if not isinstance(v, dict):
        return str(v)
    k = v['s']
    if k == 'config':
        if v['name'] in ctx.launch_configurations:
            return ctx.launch_configurations[v['name']]
        if v.get('default') is not None:
            return resolve(v['default'], ctx)
        raise RuntimeError(f"launch configuration '{v['name']}' does not exist")
    if k == 'path':
        return os.path.join(*[resolve(x, ctx) for x in v['parts']])
    if k == 'share':
        from ament_index_python.packages import get_package_share_directory
        return get_package_share_directory(resolve(v['pkg'], ctx))
    if k == 'env':
        return os.environ.get(resolve(v['name'], ctx), v.get('default') or '')
    if k == 'eq':
        return str(resolve(v['a'], ctx) == resolve(v['b'], ctx)).lower()
    if k == 'python':
        return str(eval(resolve(v['expr'], ctx)))
    raise RuntimeError(f"substitution '{k}' cannot be resolved here")


def sub(x):
    """Plain data for a string, a substitution or a list of both."""
    if x is None:
        return None
    if isinstance(x, Substitution):
        return x.ir()
    if isinstance(x, (list, tuple)):
        return [sub(y) for y in x]
    if isinstance(x, bool):
        return str(x)
    return str(x)


class LaunchDescriptionEntity:
    def __init__(self, condition=None, **kw):
        self.condition = condition

    def data(self):
        raise NotImplementedError

    def ir(self):
        d = self.data()
        if self.condition is not None:
            d['cond'] = self.condition.ir()
        if getattr(self, '_ref', None):
            d['ref'] = self._ref
        return d


Action = LaunchDescriptionEntity


def ref(action):
    global _ref
    if not getattr(action, '_ref', None):
        _ref += 1
        action._ref = _ref
    return action._ref


def entities(lst):
    if lst is None:
        return []
    if not isinstance(lst, (list, tuple)):
        lst = [lst]
    out = []
    for e in lst:
        if isinstance(e, LaunchDescription):
            out += e.ir()
        elif not hasattr(e, 'ir'):
            raise TypeError(f"'{type(e).__name__}' object is not a launch action. LaunchDescription takes a list of actions.")
        else:
            out.append(e)
    # Handlers are registered first, and every action gets its final reference.
    done = [e if isinstance(e, dict) else e.ir() for e in out if isinstance(e, dict) or type(e).__name__ == 'RegisterEventHandler']
    return done + [e.ir() for e in out if not isinstance(e, dict) and type(e).__name__ != 'RegisterEventHandler']


class LaunchDescription:
    def __init__(self, initial_entities=None, **kw):
        self._e = list(initial_entities or [])

    entities = property(lambda s: s._e)

    def add_action(self, a):
        self._e.append(a)

    add_entity = add_action

    def ir(self):
        return entities(self._e)


class LaunchDescriptionSource:
    def __init__(self, location, **kw):
        self.location = location


class LaunchService:
    def __init__(self, **kw):
        raise RuntimeError('LaunchService is not available here. Start this file with ros2 launch.')
#=== launch/substitutions.py
import os

from launch.core import Substitution, sub


class TextSubstitution(Substitution):
    def __init__(self, *, text):
        self.text = text

    def ir(self):
        return self.text


class LaunchConfiguration(Substitution):
    def __init__(self, variable_name, *, default=None):
        self.variable_name = variable_name
        self.default = default

    def ir(self):
        return {'s': 'config', 'name': self.variable_name, 'default': sub(self.default)}


class PathJoinSubstitution(Substitution):
    def __init__(self, substitutions):
        self.parts = list(substitutions)

    def ir(self):
        return {'s': 'path', 'parts': [sub(x) for x in self.parts]}

    def __truediv__(self, o):
        return PathJoinSubstitution(self.parts + [o])


class EnvironmentVariable(Substitution):
    def __init__(self, name, *, default_value=None):
        self.name = name
        self.default = default_value

    def ir(self):
        d = {'s': 'env', 'name': sub(self.name)}
        if self.default is not None:
            d['default'] = sub(self.default)
        return d


class Command(Substitution):
    def __init__(self, command, on_stderr='fail'):
        self.command = command

    def ir(self):
        return {'s': 'command', 'cmd': sub(self.command)}


class FindExecutable(Substitution):
    def __init__(self, *, name):
        self.name = name

    def ir(self):
        return sub(self.name)


class PythonExpression(Substitution):
    def __init__(self, expression, python_modules=None):
        self.expression = expression

    def ir(self):
        return {'s': 'python', 'expr': sub(self.expression)}


class ThisLaunchFileDir(Substitution):
    def ir(self):
        return {'s': 'dirname'}


class EqualsSubstitution(Substitution):
    def __init__(self, left, right):
        self.a, self.b = left, right

    def ir(self):
        return {'s': 'eq', 'a': sub(self.a), 'b': sub(self.b)}


class NotEqualsSubstitution(EqualsSubstitution):
    def ir(self):
        return {'s': 'not', 'x': super().ir()}


class NotSubstitution(Substitution):
    def __init__(self, value):
        self.value = value

    def ir(self):
        return {'s': 'not', 'x': sub(self.value)}


_ = os
#=== launch/conditions.py
from launch.core import sub


class IfCondition:
    def __init__(self, predicate_expression):
        self.p = predicate_expression

    def ir(self):
        return sub(self.p)


class UnlessCondition(IfCondition):
    def ir(self):
        return {'s': 'not', 'x': sub(self.p)}


class LaunchConfigurationEquals:
    def __init__(self, name, value):
        self.name, self.value = name, value

    def ir(self):
        return {'s': 'eq', 'a': {'s': 'config', 'name': self.name, 'default': ''}, 'b': sub(self.value)}


class LaunchConfigurationNotEquals(LaunchConfigurationEquals):
    def ir(self):
        return {'s': 'not', 'x': super().ir()}
#=== launch/launch_description_sources.py
from launch.core import LaunchDescriptionSource


class PythonLaunchDescriptionSource(LaunchDescriptionSource):
    pass


class XMLLaunchDescriptionSource(LaunchDescriptionSource):
    pass


class YAMLLaunchDescriptionSource(LaunchDescriptionSource):
    pass


class AnyLaunchDescriptionSource(LaunchDescriptionSource):
    pass


FrontendLaunchDescriptionSource = AnyLaunchDescriptionSource
#=== launch/launch_description_source.py
from launch.core import LaunchDescriptionSource  # noqa: F401
#=== launch/launch_context.py
from launch.core import LaunchContext  # noqa: F401
#=== launch/events/__init__.py
class Shutdown:
    def __init__(self, *, reason='', due_to_sigint=False):
        self.reason = reason


class matches_action:
    def __init__(self, action):
        self.target = action
#=== launch/event_handlers.py
from launch.core import ref


class _Handler:
    when = 'on_exit'

    def __init__(self, *, target_action=None, on_exit=None, on_start=None, **kw):
        self.target = target_action
        self.do = on_exit if self.when == 'on_exit' else on_start

    def data(self):
        from launch.core import entities
        return {'type': self.when, 'ref': ref(self.target) if self.target is not None else None, 'actions': entities(self.do)}


class OnProcessExit(_Handler):
    pass


class OnProcessStart(_Handler):
    when = 'on_start'


class OnShutdown(_Handler):
    def __init__(self, *, on_shutdown=None, **kw):
        super().__init__(on_exit=[])
#=== launch/actions.py
from launch.core import Action, entities, ref, sub


class DeclareLaunchArgument(Action):
    def __init__(self, name, *, default_value=None, description=None, choices=None, condition=None):
        super().__init__(condition)
        self.name = name
        self.default_value = default_value
        self.description = description
        self.choices = choices

    def data(self):
        d = self.description or ''
        if self.choices:
            d += f' Valid choices are: {list(self.choices)}'
        return {'type': 'arg', 'name': self.name, 'default': sub(self.default_value), 'desc': d.strip()}


class SetLaunchConfiguration(Action):
    def __init__(self, name, value, condition=None):
        super().__init__(condition)
        self.name, self.value = name, value

    def data(self):
        return {'type': 'let', 'name': sub(self.name), 'value': sub(self.value)}


class SetEnvironmentVariable(SetLaunchConfiguration):
    def data(self):
        return {'type': 'set_env', 'name': sub(self.name), 'value': sub(self.value)}


class LogInfo(Action):
    def __init__(self, *, msg, condition=None):
        super().__init__(condition)
        self.msg = msg

    def data(self):
        return {'type': 'log', 'msg': sub(self.msg)}


class IncludeLaunchDescription(Action):
    def __init__(self, launch_description_source, *, launch_arguments=None, condition=None):
        super().__init__(condition)
        self.source = launch_description_source
        self.args = launch_arguments

    def data(self):
        loc = getattr(self.source, 'location', self.source)
        return {'type': 'include', 'file': sub(loc), 'args': {str(k): sub(v) for k, v in (self.args or [])}}


class GroupAction(Action):
    def __init__(self, actions, *, scoped=True, forwarding=True, launch_configurations=None, condition=None):
        super().__init__(condition)
        self.actions = actions
        self.scoped = scoped

    def data(self):
        return {'type': 'group', 'actions': entities(self.actions), 'scoped': self.scoped}


class TimerAction(Action):
    def __init__(self, *, period, actions, condition=None):
        super().__init__(condition)
        self.period = period
        self.actions = actions

    def data(self):
        return {'type': 'timer', 'period': sub(self.period), 'actions': entities(self.actions)}


class ExecuteProcess(Action):
    def __init__(self, *, cmd, name=None, shell=False, output='log', cwd=None, env=None, additional_env=None, on_exit=None, respawn=False, condition=None, **kw):
        super().__init__(condition)
        self.cmd, self.name, self.shell, self.output, self.cwd, self.respawn, self.on_exit = cmd, name, shell, output, cwd, respawn, on_exit

    def data(self):
        return {'type': 'exec', 'cmd': [sub(x) for x in self.cmd], 'name': sub(self.name), 'shell': self.shell, 'output': self.output, 'cwd': sub(self.cwd), 'respawn': self.respawn, 'shutdown': type(self.on_exit).__name__ in ('Shutdown', 'EmitEvent')}


ExecuteLocal = ExecuteProcess


class RegisterEventHandler(Action):
    def __init__(self, event_handler, *, condition=None):
        super().__init__(condition)
        self.handler = event_handler

    def data(self):
        return self.handler.data()


class Shutdown(Action):
    def __init__(self, *, reason='', condition=None):
        super().__init__(condition)

    def data(self):
        return {'type': 'shutdown'}


class EmitEvent(Shutdown):
    def __init__(self, *, event=None, condition=None):
        super().__init__(condition=condition)
        self.event = event

    def data(self):
        m = getattr(self.event, 'matcher', None)
        if m is None:
            return super().data()
        return {'type': 'transition', 'target': ref(m.target), 'ids': [self.event.transition_id]}


class OpaqueFunction(Action):
    def __init__(self, *, function, args=None, kwargs=None, condition=None):
        super().__init__(condition)
        self.fn, self.args, self.kwargs = function, args or [], kwargs or {}

    def data(self):
        import n2r_tools
        r = self.fn(n2r_tools.context, *self.args, **self.kwargs)
        return {'type': 'group', 'scoped': False, 'actions': entities(r)}
#=== launch_ros/__init__.py
#=== launch_ros/actions.py
from launch.actions import Action
from launch.core import sub


def _val(v):
    from launch.core import Substitution
    from launch_ros.parameter_descriptions import ParameterValue
    if isinstance(v, ParameterValue):
        return {'s': 'value', 'v': sub(v.value), 't': 'str' if v.value_type is str else None}
    if isinstance(v, Substitution):
        return v.ir()
    if isinstance(v, dict):
        return {str(k) if not isinstance(k, Substitution) else k.perform(None): _val(x) for k, x in v.items()}
    if isinstance(v, bool) or isinstance(v, (int, str)):
        return v
    if isinstance(v, float):
        return {'s': 'float', 'v': v}
    if isinstance(v, (list, tuple)):
        return [_val(x) for x in v]
    raise TypeError(f'Unexpected type for parameter value {v!r}')


def _params(ps):
    if ps is not None and not isinstance(ps, (list, tuple)):
        raise TypeError("Expected 'parameters' to be a list of dictionaries or file paths")
    return [_val(p) if isinstance(p, dict) else sub(p) for p in ps or []]


class Node(Action):
    def __init__(self, *, executable, package=None, name=None, namespace=None, parameters=None, remappings=None, arguments=None, ros_arguments=None, output='log', condition=None, respawn=False, respawn_delay=None, prefix=None, emulate_tty=False, on_exit=None, exec_name=None, env=None, additional_env=None, **kw):
        super().__init__(condition)
        self.package, self.executable, self.name, self.namespace = package, executable, name, namespace
        self.parameters, self.remappings, self.arguments, self.ros_arguments = parameters, remappings, arguments, ros_arguments
        self.output, self.respawn, self.respawn_delay, self.on_exit = output, respawn, respawn_delay, on_exit

    def data(self):
        o = self.output if isinstance(self.output, str) else 'screen'
        return {'type': 'node', 'pkg': sub(self.package), 'exec': sub(self.executable), 'name': sub(self.name), 'ns': sub(self.namespace), 'params': _params(self.parameters), 'remaps': [[sub(a), sub(b)] for a, b in self.remappings or []],
                'args': [sub(x) for x in list(self.arguments or []) + (['--ros-args', *self.ros_arguments] if self.ros_arguments else [])], 'output': o, 'respawn': bool(self.respawn), 'respawn_delay': self.respawn_delay, 'shutdown': type(self.on_exit).__name__ == 'Shutdown'}


class LifecycleNode(Node):
    def __init__(self, *, name, namespace, autostart=False, **kw):
        super().__init__(name=name, namespace=namespace, **kw)
        self.autostart = autostart

    def data(self):
        a = self.autostart
        return {**super().data(), 'managed': True, 'autostart': a if isinstance(a, bool) else sub(a)}


class LifecycleTransition(Action):
    def __init__(self, *, lifecycle_node_names, transition_ids, condition=None):
        super().__init__(condition)
        if len(transition_ids) == 0:
            raise ValueError('No transition_ids provided.')
        if len(lifecycle_node_names) == 0:
            raise ValueError('No lifecycle_node_names provided.')
        self.names, self.ids = lifecycle_node_names, transition_ids

    def data(self):
        return {'type': 'transition', 'names': [sub(n) for n in self.names], 'ids': [i if isinstance(i, int) else sub(i) for i in self.ids]}


class PushRosNamespace(Action):
    def __init__(self, namespace, condition=None):
        super().__init__(condition)
        self.namespace = namespace

    def data(self):
        return {'type': 'push_ns', 'ns': sub(self.namespace)}


PushROSNamespace = PushRosNamespace


class SetParameter(Action):
    def __init__(self, name, value, condition=None):
        super().__init__(condition)
        self.name, self.value = name, value

    def data(self):
        return {'type': 'set_param', 'name': self.name, 'value': _val(self.value)}


class SetRemap(Action):
    def __init__(self, src, dst, condition=None):
        super().__init__(condition)
        self.src, self.dst = src, dst

    def data(self):
        return {'type': 'set_remap', 'from': sub(self.src), 'to': sub(self.dst)}


class ComposableNodeContainer(Node):
    def __init__(self, *, name, namespace, composable_node_descriptions=None, **kw):
        super().__init__(name=name, namespace=namespace, **kw)
        self.comps = composable_node_descriptions or []

    def data(self):
        return {**super().data(), 'type': 'container', 'comps': [c.data() for c in self.comps]}


class LoadComposableNodes(Action):
    def __init__(self, *, target_container, composable_node_descriptions, condition=None):
        super().__init__(condition)

    def data(self):
        raise RuntimeError('LoadComposableNodes is not supported here. Use ComposableNodeContainer.')
#=== launch_ros/events/__init__.py
#=== launch_ros/events/lifecycle.py
class ChangeState:
    def __init__(self, *, lifecycle_node_matcher, transition_id):
        self.matcher, self.transition_id = lifecycle_node_matcher, transition_id
#=== launch_ros/event_handlers.py
from launch.core import entities, ref


class OnStateTransition:
    def __init__(self, *, entities, target_lifecycle_node=None, transition=None, start_state=None, goal_state=None, **kw):
        self.do, self.target, self.by, self.start, self.goal = entities, target_lifecycle_node, transition, start_state, goal_state

    def data(self):
        return {'type': 'on_state', 'ref': ref(self.target) if self.target is not None else None, 'by': self.by, 'from': self.start, 'to': self.goal, 'actions': entities(self.do)}
#=== launch_ros/descriptions/__init__.py
from launch.core import sub
from launch_ros.parameter_descriptions import ParameterFile, ParameterValue  # noqa: F401


class ComposableNode:
    def __init__(self, *, package, plugin, name=None, namespace=None, parameters=None, remappings=None, extra_arguments=None, condition=None):
        self.package, self.plugin, self.name, self.namespace, self.parameters, self.remappings = package, plugin, name, namespace, parameters, remappings

    def data(self):
        return {'pkg': sub(self.package), 'plugin': sub(self.plugin), 'name': sub(self.name), 'ns': sub(self.namespace)}
#=== launch_ros/parameter_descriptions.py
from launch.core import Substitution, sub


class ParameterValue:
    def __init__(self, value, *, value_type=None):
        self.value, self.value_type = value, value_type


class ParameterFile(Substitution):
    def __init__(self, param_file, *, allow_substs=False):
        self.param_file = param_file

    def ir(self):
        return sub(self.param_file)
#=== launch_ros/substitutions.py
from launch.core import Substitution, sub


class FindPackageShare(Substitution):
    def __init__(self, package):
        self.package = package

    def ir(self):
        return {'s': 'share', 'pkg': sub(self.package)}

    def find(self, package):
        from ament_index_python.packages import get_package_share_directory
        return get_package_share_directory(package)


class FindPackagePrefix(FindPackageShare):
    pass
#=== setuptools.py
"""Captures what setup.py asks for, so colcon can install it."""
import os

captured = None


def setup(**kw):
    global captured
    captured = kw


def find_packages(where='.', exclude=(), include=('*',)):
    out = []
    for root, dirs, files in os.walk(where):
        dirs.sort()
        rel = os.path.relpath(root, where)
        if rel != '.' and '__init__.py' in files:
            name = rel.replace(os.sep, '.')
            if not any(name == e or name.startswith(e.rstrip('*').rstrip('.') + '.') for e in exclude):
                out.append(name)
    return out


find_namespace_packages = find_packages
#=== n2r_tools.py
"""Evaluates setup.py and launch files."""
import os
import sys

context = None


def setup(m):
    import setuptools
    setuptools.captured = None
    os.chdir(m['cwd'])
    with open(m['path'], encoding='utf-8') as f:
        src = f.read()
    exec(compile(src, m['path'], 'exec'), {'__name__': '__main__', '__file__': m['path']})
    kw = setuptools.captured
    if kw is None:
        return {'error': "error: setup.py never calls setup()"}
    eps = kw.get('entry_points') or {}
    scripts = eps.get('console_scripts', []) if isinstance(eps, dict) else []
    if isinstance(scripts, str):
        scripts = [scripts]
    data = []
    for d in kw.get('data_files') or []:
        if not isinstance(d, (list, tuple)) or len(d) != 2:
            return {'error': f"error in {kw.get('name')} setup command: 'data_files' items must be (directory, [files]) pairs, got {d!r}"}
        data.append([str(d[0]), [str(x) for x in d[1]]])
    return {'setup': {'name': kw.get('name'), 'version': str(kw.get('version', '0.0.0')), 'packages': list(kw.get('packages') or []), 'data_files': data, 'scripts': list(scripts)}}


def launch(m):
    global context
    from launch.core import LaunchContext, LaunchDescription, entities
    context = LaunchContext(m['given'])
    with open(m['path'], encoding='utf-8') as f:
        src = f.read()
    sys.path.insert(0, os.path.dirname(m['path']))
    try:
        ns = {'__name__': 'launch_file', '__file__': m['path']}
        exec(compile(src, m['path'], 'exec'), ns)
        fn = ns.get('generate_launch_description')
        if fn is None:
            return {'missing': True}
        d = fn()
        if not isinstance(d, LaunchDescription):
            return {'none': type(d).__name__}
        from launch.actions import DeclareLaunchArgument
        for e in d.entities:
            if isinstance(e, DeclareLaunchArgument) and e.name not in context.launch_configurations and isinstance(e.default_value, str):
                context.launch_configurations[e.name] = e.default_value
        return {'actions': entities(d.entities)}
    finally:
        sys.path.pop(0)


def trace(m):
    """Runs a file and writes down every line it executes, with the variables."""
    import ast
    import builtins
    import contextlib
    import io
    import reprlib
    import time
    import types
    import n2r_rt as rt
    path, limit = m['path'], 900
    texts, steps, out, error = {}, [], io.StringIO(), None
    short = reprlib.Repr()
    short.maxlist = short.maxtuple = 10
    short.maxdict = 8
    short.maxstring = short.maxother = 70
    skip = (types.ModuleType, types.FunctionType, types.BuiltinFunctionType, type)

    class Enough(BaseException):
        pass

    def shown(v):
        if type(v).__module__ == '__main__' and hasattr(v, '__dict__'):
            inner = ', '.join(f'{k}={short.repr(x)}' for k, x in list(vars(v).items())[:8])
            return f'{type(v).__name__}({inner})'
        return short.repr(v)

    def values(d):
        return {k: shown(v) for k, v in list(d.items()) if not k.startswith('__') and k != '.0' and not isinstance(v, skip)}

    def depth(f):
        n = 0
        while f is not None:
            n += f.f_code.co_filename in texts
            f = f.f_back
        return n

    def watch(frame, event, arg):
        name = frame.f_code.co_filename
        if not name.startswith('/home/'):
            return None
        if name not in texts:
            with open(name, encoding='utf-8') as f:
                texts[name] = f.read()
        if event in ('line', 'return'):
            if len(steps) >= limit:
                raise Enough
            func = frame.f_code.co_name
            steps.append({'file': name, 'line': frame.f_lineno, 'func': '' if func == '<module>' else func, 'end': event == 'return', 'vars': values(frame.f_locals), 'back': shown(arg) if event == 'return' and func != '<module>' else None, 'out': len(out.getvalue()), 'depth': depth(frame)})
        return watch

    with open(path, encoding='utf-8') as f:
        src = f.read()
    rt.cur.paths = [os.path.dirname(path)]
    os.chdir(os.path.dirname(path))
    old = time.sleep, builtins.input

    def no_input(prompt=''):
        raise EOFError('this view cannot ask questions. Run the file in the terminal instead')
    time.sleep, builtins.input = (lambda s: None), no_input
    try:
        code = compile(src, path, 'exec', dont_inherit=True)
        with contextlib.redirect_stdout(out):
            sys.settrace(watch)
            try:
                exec(code, {'__name__': '__main__', '__file__': path, '__builtins__': builtins})
            finally:
                sys.settrace(None)
    except Enough:
        error = f'Stopped after {limit} steps. The program would go on.'
    except SystemExit:
        pass
    except BaseException as e:
        error = rt.format_exc(e)
    finally:
        time.sleep, builtins.input = old
        for n in list(rt.cur.own):
            sys.modules.pop(n, None)
    return {'steps': steps, 'texts': texts, 'out': out.getvalue(), 'error': error, 'path': path}
#=== pytest.py
"""The parts of pytest that small test files use."""
import inspect
import math

import n2r_rt as _rt


class SkipTest(Exception):
    pass


def skip(reason=''):
    raise SkipTest(reason)


def fail(reason=''):
    raise AssertionError(reason)


def fixture(fn=None, **kw):
    def deco(f):
        f._fixture = True
        return f
    return deco(fn) if callable(fn) else deco


class _Approx:
    def __init__(self, v, rel, abs_):
        self.v, self.rel, self.abs = v, rel, abs_

    def _one(self, a, b):
        return math.isclose(a, b, rel_tol=self.rel if self.rel is not None else 1e-6, abs_tol=self.abs if self.abs is not None else 1e-12)

    def __eq__(self, o):
        if isinstance(self.v, (list, tuple)):
            return len(o) == len(self.v) and all(self._one(a, b) for a, b in zip(o, self.v))
        return self._one(o, self.v)

    def __repr__(self):
        return f'{self.v} ± {self.abs or 1e-06:.1e}'


def approx(expected, rel=None, abs=None, nan_ok=False):
    return _Approx(expected, rel, abs)


class raises:
    def __init__(self, exc, match=None):
        self.exc, self.match = exc, match
        self.value = None

    def __enter__(self):
        return self

    def __exit__(self, t, v, tb):
        import re
        if t is None:
            raise AssertionError(f'DID NOT RAISE {self.exc}')
        if not issubclass(t, self.exc):
            return False
        self.value = v
        if self.match and not re.search(self.match, str(v)):
            raise AssertionError(f"Regex pattern did not match.\n Regex: {self.match!r}\n Input: {str(v)!r}")
        return True


class _Mark:
    def __getattr__(self, name):
        def make(*a, **kw):
            if name == 'parametrize':
                def deco(f):
                    f._cases = [x.strip() for x in a[0].split(',')] if isinstance(a[0], str) else list(a[0]), list(a[1])
                    return f
                return deco
            if name == 'skip':
                def deco(f):
                    f._skip = kw.get('reason', a[0] if a and isinstance(a[0], str) else '')
                    return f
                return deco(a[0]) if a and callable(a[0]) else deco
            return a[0] if a and callable(a[0]) else (lambda f: f)
        return make


mark = _Mark()


@_rt.blocking
async def _call(fn, *args, **kw):
    r = fn(*args, **kw)
    return await r if hasattr(r, '__await__') else r


@_rt.blocking
async def _with(mod, fn, extra=None):
    """Calls a test with the fixtures it names."""
    closers = []
    args = dict(extra or {})

    async def value(name):
        f = getattr(mod, name, None)
        if f is None or not getattr(f, '_fixture', False):
            raise AssertionError(f"fixture '{name}' not found")
        kw = {p: await value(p) for p in inspect.signature(f).parameters}
        if inspect.isgeneratorfunction(f):
            g = f(**kw)
            v = next(g)
            closers.append(g)
            return v
        return await _call(f, **kw)
    try:
        for p in inspect.signature(fn).parameters:
            if p not in args and p != 'self':
                args[p] = await value(p)
        await _call(fn, **args)
    finally:
        for g in reversed(closers):
            next(g, None)


@_rt.blocking
async def _run(files):
    import importlib
    import os
    import sys
    import unittest
    res = []
    texts = []
    for path in files:
        with open(path, encoding='utf-8') as f:
            texts.append(f.read())
    _rt.cur.names, _rt.cur.classes = _rt.analyse(_rt.user_sources(_rt.cur.paths, texts))
    for path in files:
        name = os.path.splitext(os.path.basename(path))[0]
        sys.path.insert(0, os.path.dirname(os.path.abspath(path)))
        _rt.cur.paths.insert(0, os.path.dirname(os.path.abspath(path)))
        cases = []
        try:
            mod = importlib.import_module(name)
        except BaseException as e:
            res.append({'name': name, 'outcome': 'error', 'text': _rt.format_exc(e)})
            continue
        for k, v in list(vars(mod).items()):
            if k.startswith('test_') and callable(v):
                names, rows = getattr(v, '_cases', ([], [None]))
                for row in rows:
                    extra = {} if row is None else dict(zip(names, row if len(names) > 1 else [row]))
                    cases.append((k + (f'[{"-".join(map(str, extra.values()))}]' if extra else ''), v, extra, None))
            elif inspect.isclass(v) and (k.startswith('Test') or issubclass(v, unittest.TestCase)) and v.__module__ == name:
                for m in dir(v):
                    if m.startswith('test'):
                        cases.append((f'{k}::{m}', m, {}, v))
        for label, fn, extra, cls in cases:
            r = {'name': f'{name}.{label}', 'outcome': 'passed', 'text': ''}
            try:
                if cls:
                    inst = cls() if not issubclass(cls, unittest.TestCase) else cls(fn)
                    up, down = (getattr(inst, a, None) or getattr(inst, b, None) for a, b in (('setUp', 'setup_method'), ('tearDown', 'teardown_method')))
                    if up:
                        await _call(up)
                    try:
                        await _with(mod, getattr(inst, fn))
                    finally:
                        if down:
                            await _call(down)
                elif hasattr(fn, '_skip'):
                    raise SkipTest(fn._skip)
                else:
                    await _with(mod, fn, extra)
            except (SkipTest, unittest.SkipTest) as e:
                r.update(outcome='skipped', text=str(e))
            except Exception as e:
                r.update(outcome='failed', text=_rt.format_exc(e))
            res.append(r)
    _rt.post('tests', tests=res)
    return res


@_rt.blocking
async def _main(args):
    import os
    import sys
    files = []
    for a in [x for x in args if not x.startswith('-')] or ['.']:
        if os.path.isdir(a):
            files += [os.path.join(r, f) for r, _, fs in sorted(os.walk(a)) for f in sorted(fs) if f.startswith('test_') and f.endswith('.py')]
        else:
            files.append(a)
    res = await _run(files)
    print('============================= test session starts ==============================')
    print(f'collected {len(res)} items\n')
    print(''.join({'passed': '.', 'failed': 'F', 'error': 'E', 'skipped': 's'}[r['outcome']] for r in res))
    bad = [r for r in res if r['outcome'] in ('failed', 'error')]
    for r in bad:
        print(f"\n____________________ {r['name']} ____________________\n{r['text']}")
    n = {k: sum(r['outcome'] == k for r in res) for k in ('failed', 'passed', 'skipped', 'error')}
    print('=== ' + ', '.join(f'{v} {k}' for k, v in n.items() if v) + ' ===')
    sys.exit(1 if bad else 0)
