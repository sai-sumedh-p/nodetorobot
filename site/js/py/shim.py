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
        self.bags = m.get('bags') or {}    # the recordings on the disk, if a program asks for them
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


ROS_MODS = {'rclpy', 'launch', 'launch_ros', 'launch_xml', 'launch_testing', 'ament_index_python', 'tf2_ros', 'tf2_geometry_msgs', 'tf_transformations', 'nav2_simple_commander', 'rcl_interfaces', 'moveit', 'moveit_configs_utils',
            'message_filters', 'rosidl_runtime_py', 'sensor_msgs_py', 'rosbag2_py'}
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
            # Our rclpy lies in another folder than the original. Nobody shall see that.
            post('out', s=str(s).replace(HOME, LIB), err=self.err)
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
LIB = '/opt/ros/lyrical/lib/python3.14/site-packages/'
# What a real traceback shows between the lines of the learner: the places in rclpy that an error passes.
# Made from the original by tests/real/frames.py. Do not change it by hand.
FRAMES = r'''
@spin
  File "$Lrclpy/__init__.py", line 324, in spin
    executor.spin_once()
    ~~~~~~~~~~~~~~~~~~^^
@spin_node_once
  File "$Lrclpy/__init__.py", line 303, in spin_once
    executor.spin_once(timeout_sec=timeout_sec)
    ~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^
@spin_future
  File "$Lrclpy/__init__.py", line 351, in spin_until_future_complete
    executor.spin_until_future_complete(future, timeout_sec)
    ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^^^^
@x_spin
  File "$Lrclpy/executors.py", line 403, in spin
    self._spin_once_impl()
    ~~~~~~~~~~~~~~~~~~~~^^
@x_future
  File "$Lrclpy/executors.py", line 429, in spin_until_future_complete
    self._spin_once_until_future_complete(future, timeout_sec)
    ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^^^^
@x_future_left
  File "$Lrclpy/executors.py", line 447, in spin_until_future_complete
    self._spin_once_until_future_complete(future, timeout_left)
    ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^
@init
  File "$Lrclpy/__init__.py", line 137, in init
    return InitContextManager(args, context, domain_id, signal_handler_options)
@init2
  File "$Lrclpy/__init__.py", line 95, in __init__
    self.context.init(args, domain_id=domain_id)
    ~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^^
@init3
  File "$Lrclpy/context.py", line 93, in init
    raise RuntimeError('Context.init() must only be called once')
@shutdown
  File "$Lrclpy/__init__.py", line 179, in shutdown
    _shutdown(context=context)
    ~~~~~~~~~^^^^^^^^^^^^^^^^^
@shutdown2
  File "$Lrclpy/utilities.py", line 81, in shutdown
    context.shutdown()
    ~~~~~~~~~~~~~~~~^^
@shutdown3
  File "$Lrclpy/context.py", line 164, in shutdown
    raise RuntimeError('Context must be initialized before it can be shutdown')
@no_executor
  File "$Lrclpy/__init__.py", line 298, in spin_once
    executor = get_global_executor() if executor is None else executor
               ~~~~~~~~~~~~~~~~~~~^^
@no_executor2
  File "$Lrclpy/__init__.py", line 150, in get_global_executor
    __executor = SingleThreadedExecutor()
@no_executor3
  File "$Lrclpy/executors.py", line 1005, in __init__
    super().__init__(context=context)
    ~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^
@no_executor4
  File "$Lrclpy/executors.py", line 225, in __init__
    self._guard: Optional[GuardCondition] = GuardCondition(
                                            ~~~~~~~~~~~~~~^
        callback=None, callback_group=None, context=self._context)
        ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
@no_executor5
  File "$Lrclpy/guard_condition.py", line 43, in __init__
    raise RuntimeError('Context must be initialized a GuardCondition can be created')
@run
  File "$Lrclpy/executors.py", line 1022, in _spin_once_impl
    handler()
    ~~~~~~~^^
@run2
  File "$Lrclpy/task.py", line 334, in __call__
    self._execute_coroutine_step(self._handler)
    ~~~~~~~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^
@once
  File "$Lrclpy/executors.py", line 1033, in spin_once
    self._spin_once_impl(timeout_sec)
    ~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^
@once_future
  File "$Lrclpy/executors.py", line 1042, in _spin_once_until_future_complete
    self._spin_once_impl(timeout_sec, future.done)
    ~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^
@raise
  File "$Lrclpy/executors.py", line 1025, in _spin_once_impl
    raise exception
@wait
  File "$Lrclpy/executors.py", line 1013, in _spin_once_impl
    handler, entity, node = self.wait_for_ready_callbacks(
                            ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~^
        timeout_sec, None, wait_condition)
        ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
@once_m
  File "$Lrclpy/executors.py", line 1125, in spin_once
    self._spin_once_impl(timeout_sec)
    ~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^
@once_future_m
  File "$Lrclpy/executors.py", line 1134, in _spin_once_until_future_complete
    self._spin_once_impl(timeout_sec, future.done)
    ~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^
@raise_m
  File "$Lrclpy/executors.py", line 1116, in _spin_once_impl
    future.result()  # raise any exceptions
    ~~~~~~~~~~~~~^^
@raise_m2
  File "$Lrclpy/task.py", line 115, in result
    raise exception
@wait_m
  File "$Lrclpy/executors.py", line 1099, in _spin_once_impl
    handler, entity, node = self.wait_for_ready_callbacks(
                            ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~^
        timeout_sec, None, wait_condition)
        ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
@wait2
  File "$Lrclpy/executors.py", line 983, in wait_for_ready_callbacks
    return next(self._cb_iter)
@wait3
  File "$Lrclpy/executors.py", line 885, in _wait_for_ready_callbacks
    wait_set.wait(timeout_nsec)
    ~~~~~~~~~~~~~^^^^^^^^^^^^^^
@subs
  File "$Lrclpy/executors.py", line 781, in _wait_for_ready_callbacks
    subscriptions.extend(filter(self.can_execute, node.subscriptions))
                         ~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
@ended
  File "$Lrclpy/executors.py", line 889, in _wait_for_ready_callbacks
    raise ExternalShutdownException()
@guard
  File "$Lrclpy/executors.py", line 635, in _execute
    await await_or_execute(gc.callback)
@step
  File "$Lrclpy/task.py", line 351, in _execute_coroutine_step
    result = coro.send(None)
@task
  File "$Lrclpy/task.py", line 339, in __call__
    self.set_result(self._handler(*self._args, **self._kwargs))
                    ~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
@handler
  File "$Lrclpy/executors.py", line 683, in handler
    await call_coroutine()
@take
  File "$Lrclpy/executors.py", line 675, in handler
    call_coroutine = take_from_wait_list(entity)
@await
  File "$Lrclpy/executors.py", line 139, in await_or_execute
    return callback(*args)
@timer
  File "$Lrclpy/executors.py", line 535, in _execute
    await await_or_execute(tmr.callback)
@sub
  File "$Lrclpy/executors.py", line 564, in _execute
    await await_or_execute(sub.callback, *msg_tuple)
@service
  File "$Lrclpy/executors.py", line 617, in _execute
    response = await await_or_execute(srv.callback, request, srv.srv_type.Response())
               ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
@waitable
  File "$Lrclpy/executors.py", line 644, in _execute
    await waitable.execute(data)
@timer_kind
  File "$Lrclpy/executors.py", line 524, in _take_timer
    arg_name = check_argument_type(tmr.callback, target_type=TimerInfo)
@timer_kind2
  File "$Lrclpy/executors.py", line 513, in check_argument_type
    sig = inspect.signature(callback_func)
@timer_none
  File "$Lrclpy/executors.py", line 525, in _take_timer
    if arg_name is not None:
       ^^^^^^^^
@send
  File "$Lrclpy/executors.py", line 618, in _execute
    srv.send_response(response, header)
    ~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^
@send2
  File "$Lrclpy/service.py", line 199, in send_response
    self._send_response(response, header)
    ~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^
@send3
  File "$Lrclpy/service.py", line 80, in _send_response
    raise TypeError()
@node
  File "$Lrclpy/node.py", line 2123, in __init__
    super().__init__(
    ~~~~~~~~~~~~~~~~^
        node_name=node_name,
        ^^^^^^^^^^^^^^^^^^^^
    ...<11 lines>...
        enable_logger_service=enable_logger_service,
        ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
    )
    ^
@no_init
  File "$Lrclpy/node.py", line 177, in __init__
    raise NotInitializedException('cannot create node')
@c_node
  File "$Lrclpy/node.py", line 183, in __init__
    self.__node = _rclpy.Node(
                  ~~~~~~~~~~~^
        node_name,
        ^^^^^^^^^^
    ...<5 lines>...
        rosout_qos_profile.get_c_qos_profile()
        ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
    )
    ^
@node_name
  File "$Lrclpy/node.py", line 194, in __init__
    validate_node_name(node_name)
    ~~~~~~~~~~~~~~~~~~^^^^^^^^^^^
@node_name2
  File "$Lrclpy/validate_node_name.py", line 36, in validate_node_name
    raise InvalidNodeNameException(node_name, error_msg, invalid_index)
@namespace
  File "$Lrclpy/node.py", line 200, in __init__
    validate_namespace(namespace)
    ~~~~~~~~~~~~~~~~~~^^^^^^^^^^^
@group
  File "$Lrclpy/node.py", line 2208, in default_callback_group
    return self._default_callback_group
           ^^^^^^^^^^^^^^^^^^^^^^^^^^^^
@handle
  File "$Lrclpy/node.py", line 257, in handle
    return self.__node
           ^^^^^^^^^^^
@logger
  File "$Lrclpy/node.py", line 320, in get_logger
    return self._logger
           ^^^^^^^^^^^^
@create_node
  File "$Lrclpy/__init__.py", line 260, in create_node
    return Node(
        node_name, context=context, cli_args=cli_args, namespace=namespace,
    ...<9 lines>...
        enable_logger_service=enable_logger_service
        )
@pub
  File "$Lrclpy/node.py", line 2261, in create_publisher
    publisher_object = self._create_publisher_handle(
        msg_type,
    ...<2 lines>...
        qos_overriding_options=qos_overriding_options
    )
@pub_group
  File "$Lrclpy/node.py", line 2259, in create_publisher
    callback_group = callback_group or self.default_callback_group
                                       ^^^^^^^^^^^^^^^^^^^^^^^^^^^
@pub_qos
  File "$Lrclpy/node.py", line 2257, in create_publisher
    qos_profile = self._validate_qos_or_depth_parameter(qos_profile)
@pub_resolve
  File "$Lrclpy/node.py", line 1935, in _create_publisher_handle
    final_topic = self.resolve_topic_name(topic)
@pub_from
  File "$Lrclpy/node.py", line 1941, in _create_publisher_handle
    raise ex from None
@pub_name
  File "$Lrclpy/node.py", line 1939, in _create_publisher_handle
    self._validate_topic_or_service_name(topic)
    ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~^^^^^^^
@pub_type
  File "$Lrclpy/node.py", line 1952, in _create_publisher_handle
    check_is_valid_msg_type(msg_type)
    ~~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^
@publish
  File "$Lrclpy/publisher.py", line 67, in publish
    self.__publisher.publish(msg)
    ~~~~~~~~~~~~~~~~~~~~~~~~^^^^^
@publish_type
  File "$Lrclpy/publisher.py", line 71, in publish
    raise TypeError('Expected {}, got {}'.format(self.msg_type, type(msg)))
@sub_qos
  File "$Lrclpy/node.py", line 2368, in create_subscription
    qos_profile = self._validate_qos_or_depth_parameter(qos_profile)
@sub_group
  File "$Lrclpy/node.py", line 2370, in create_subscription
    callback_group = callback_group or self.default_callback_group
                                       ^^^^^^^^^^^^^^^^^^^^^^^^^^^
@sub_handle
  File "$Lrclpy/node.py", line 2372, in create_subscription
    subscription_object = self._create_subscription_handle(
        msg_type,
    ...<4 lines>...
        acceptable_buffer_backends=acceptable_buffer_backends
    )
@sub_resolve
  File "$Lrclpy/node.py", line 1975, in _create_subscription_handle
    final_topic = self.resolve_topic_name(topic)
@sub_from
  File "$Lrclpy/node.py", line 1981, in _create_subscription_handle
    raise ex from None
@sub_name
  File "$Lrclpy/node.py", line 1979, in _create_subscription_handle
    self._validate_topic_or_service_name(topic)
    ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~^^^^^^^
@sub_type
  File "$Lrclpy/node.py", line 1992, in _create_subscription_handle
    check_is_valid_msg_type(msg_type)
    ~~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^
@sub_make
  File "$Lrclpy/node.py", line 2382, in create_subscription
    subscription = Subscription(
        subscription_object, msg_type,
    ...<2 lines>...
        callback_group=callback_group,
        event_callbacks=event_callbacks or SubscriptionEventCallbacks())
@sub_make2
  File "$Lrclpy/subscription.py", line 326, in __init__
    super().__init__(
    ~~~~~~~~~~~~~~~~^
        subscription_impl=subscription_impl,
        ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
    ...<4 lines>...
        raw=raw
        ^^^^^^^
    )
    ^
@sub_make3
  File "$Lrclpy/subscription.py", line 137, in __init__
    self.callback = callback
    ^^^^^^^^^^^^^
@sub_make4
  File "$Lrclpy/subscription.py", line 176, in callback
    self._set_callback_type(value)
    ~~~~~~~~~~~~~~~~~~~~~~~^^^^^^^
@sub_make5
  File "$Lrclpy/subscription.py", line 192, in _set_callback_type
    raise RuntimeError(
        'Subscription callback should be either be callable with one argument'
        '(to get only the message) or two (to get message and message info)')
@srv
  File "$Lrclpy/node.py", line 2456, in create_service
    service_impl = self._create_service_handle(
        srv_type,
        srv_name,
        qos_profile=qos_profile
    )
@srv_handle
  File "$Lrclpy/node.py", line 2015, in _create_service_handle
    with self.handle:
         ^^^^^^^^^^^
@srv_type
  File "$Lrclpy/node.py", line 2012, in _create_service_handle
    check_is_valid_srv_type(srv_type)
    ~~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^
@srv_name
  File "$Lrclpy/node.py", line 2024, in _create_service_handle
    self._validate_topic_or_service_name(srv_name, is_service=True)
    ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^^
@client
  File "$Lrclpy/node.py", line 2420, in create_client
    client_impl = self._create_client_handle(
        srv_type,
        srv_name,
        qos_profile=qos_profile
    )
@client_group
  File "$Lrclpy/node.py", line 2418, in create_client
    callback_group = self.default_callback_group
                     ^^^^^^^^^^^^^^^^^^^^^^^^^^^
@client_type
  File "$Lrclpy/node.py", line 2035, in _create_client_handle
    check_is_valid_srv_type(srv_type)
    ~~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^
@client_name
  File "$Lrclpy/node.py", line 2047, in _create_client_handle
    self._validate_topic_or_service_name(srv_name, is_service=True)
    ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^^
@call_type
  File "$Lrclpy/client.py", line 229, in call_async
    raise TypeError()
@call_wait
  File "$Lrclpy/client.py", line 208, in call
    if not event.wait(timeout_sec):
           ~~~~~~~~~~^^^^^^^^^^^^^
@wait_service
  File "$Lrclpy/client.py", line 285, in wait_for_service
    time.sleep(sleep_time)
    ~~~~~~~~~~^^^^^^^^^^^^
@wait_server
  File "$Lrclpy/action/client.py", line 755, in wait_for_server
    time.sleep(sleep_time)
    ~~~~~~~~~~^^^^^^^^^^^^
@qos
  File "$Lrclpy/node.py", line 1446, in _validate_qos_or_depth_parameter
    raise TypeError(
        'Expected QoSProfile or int, but received {!r}'.format(type(qos_or_depth)))
@resolve
  File "$Lrclpy/node.py", line 1459, in resolve_topic_name
    return _rclpy.rclpy_resolve_name(self.handle, topic, only_expand, False)
           ~~~~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
@topic
  File "$Lrclpy/node.py", line 1434, in _validate_topic_or_service_name
    validate_topic_name(topic_or_service_name, is_service=is_service)
    ~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
@topic2
  File "$Lrclpy/validate_topic_name.py", line 45, in validate_topic_name
    raise InvalidTopicNameException(name, error_msg, invalid_index)
@service2
  File "$Lrclpy/validate_topic_name.py", line 43, in validate_topic_name
    raise InvalidServiceNameException(name, error_msg, invalid_index)
@msg_type
  File "$Lrclpy/type_support.py", line 108, in check_is_valid_msg_type
    check_for_type_support(msg_type)
    ~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^
@full
  File "$Lrclpy/node.py", line 1436, in _validate_topic_or_service_name
    validate_full_topic_name(expanded_topic_or_service_name, is_service=is_service)
    ~~~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
@full2
  File "$Lrclpy/validate_full_topic_name.py", line 43, in validate_full_topic_name
    raise InvalidTopicNameException(name, error_msg, invalid_index)
@full3
  File "$Lrclpy/validate_full_topic_name.py", line 41, in validate_full_topic_name
    raise InvalidServiceNameException(name, error_msg, invalid_index)
@msg_other
  File "$Lrclpy/type_support.py", line 117, in check_is_valid_msg_type
    raise RuntimeError(
    ...<2 lines>...
    ) from None
@srv_other
  File "$Lrclpy/type_support.py", line 131, in check_is_valid_srv_type
    raise RuntimeError(
    ...<2 lines>...
    ) from None
@srv_type2
  File "$Lrclpy/type_support.py", line 124, in check_is_valid_srv_type
    check_for_type_support(srv_type)
    ~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^
@support
  File "$Lrclpy/type_support.py", line 93, in check_for_type_support
    ts = msg_or_srv_type._TYPE_SUPPORT
         ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
@timer_group
  File "$Lrclpy/node.py", line 2518, in create_timer
    callback_group = self.default_callback_group
                     ^^^^^^^^^^^^^^^^^^^^^^^^^^^
@timer_period
  File "$Lrclpy/node.py", line 2516, in create_timer
    timer_period_nsec = int(float(timer_period_sec) * S_TO_NS)
                            ~~~~~^^^^^^^^^^^^^^^^^^
@param
  File "$Lrclpy/node.py", line 367, in declare_parameter
    return self.declare_parameters('', [args], ignore_override)[0]
           ~~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
@param_over
  File "$Lrclpy/node.py", line 489, in declare_parameters
    if not ignore_override and name in self._parameter_overrides:
                                       ^^^^^^^^^^^^^^^^^^^^^^^^^
@param_only
  File "$Lrclpy/node.py", line 457, in declare_parameters
    raise TypeError(
    ...<6 lines>...
        '\t- Pass a name and a descriptor with `dynamic_typing=True')
@param_infer
  File "$Lrclpy/node.py", line 482, in declare_parameters
    descriptor.type = Parameter.Type.from_parameter_value(value).value
                      ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~^^^^^^^
@param_infer2
  File "$Lrclpy/parameter.py", line 94, in from_parameter_value
    raise TypeError(
        'The given value is not a list of one of the allowed types'
        f" '{parameter_value}'.")
@param_infer3
  File "$Lrclpy/parameter.py", line 98, in from_parameter_value
    raise TypeError(
        f"The given value is not one of the allowed types '{parameter_value}'.")
@param_none
  File "$Lrclpy/node.py", line 484, in declare_parameters
    raise ValueError(
        'Cannot declare a statically typed parameter with default value '
        'of type PARAMETER_NOT_SET')
@param_unset
  File "$Lrclpy/node.py", line 669, in get_parameter
    raise ParameterUninitializedException(name)
@param_twice
  File "$Lrclpy/node.py", line 506, in declare_parameters
    raise ParameterAlreadyDeclaredException(parameters_already_declared)
@param_common
  File "$Lrclpy/node.py", line 510, in declare_parameters
    self._declare_parameter_common(
    ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~^
        parameter_list,
        ^^^^^^^^^^^^^^^
        descriptors
        ^^^^^^^^^^^
    )
    ^
@param_kind
  File "$Lrclpy/node.py", line 567, in _declare_parameter_common
    raise InvalidParameterTypeException(
        param, Parameter.Type(descriptors[param._name].type).name)
@param_value
  File "$Lrclpy/node.py", line 569, in _declare_parameter_common
    raise InvalidParameterValueException(param.name, param.value, result.reason)
@param_get
  File "$Lrclpy/node.py", line 673, in get_parameter
    raise ParameterNotDeclaredException(name)
@param_set
  File "$Lrclpy/node.py", line 773, in set_parameters
    result = self._set_parameters_atomically([param])
@param_set2
  File "$Lrclpy/node.py", line 839, in _set_parameters_atomically
    self._check_undeclared_parameters(parameter_list)
    ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^
@param_set3
  File "$Lrclpy/node.py", line 1022, in _check_undeclared_parameters
    raise ParameterNotDeclaredException(list(undeclared_parameters))
@param_own
  File "$Lrclpy/node.py", line 661, in get_parameter
    if self.has_parameter(name):
       ~~~~~~~~~~~~~~~~~~^^^^^^
@param_own2
  File "$Lrclpy/node.py", line 596, in has_parameter
    return name in self._parameters
                   ^^^^^^^^^^^^^^^^
@log_debug
  File "$Lrclpy/impl/rcutils_logger.py", line 415, in debug
    return self.log(message, LoggingSeverity.DEBUG, **kwargs)
           ~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
@log_info
  File "$Lrclpy/impl/rcutils_logger.py", line 419, in info
    return self.log(message, LoggingSeverity.INFO, **kwargs)
           ~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
@log_warning
  File "$Lrclpy/impl/rcutils_logger.py", line 423, in warning
    return self.log(message, LoggingSeverity.WARN, **kwargs)
           ~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
@log_error
  File "$Lrclpy/impl/rcutils_logger.py", line 427, in error
    return self.log(message, LoggingSeverity.ERROR, **kwargs)
           ~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
@log_fatal
  File "$Lrclpy/impl/rcutils_logger.py", line 431, in fatal
    return self.log(message, LoggingSeverity.FATAL, **kwargs)
           ~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
@log
  File "$Lrclpy/impl/rcutils_logger.py", line 408, in log
    _rclpy.rclpy_logging_rcutils_log(
    ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~^
        severity, name, message,
        ^^^^^^^^^^^^^^^^^^^^^^^^
        caller_id.function_name, caller_id.file_path, caller_id.line_number)
        ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
@act_type
  File "$Lrclpy/action/server.py", line 355, in __init__
    check_for_type_support(action_type)
    ~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^
@act_client_type
  File "$Lrclpy/action/client.py", line 240, in __init__
    check_for_type_support(action_type)
    ~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^
@act_goal
  File "$Lrclpy/action/server.py", line 637, in execute
    await self._execute_goal_request(taken_data['goal'])
@act_goal2
  File "$Lrclpy/action/server.py", line 401, in _execute_goal_request
    response = await await_or_execute(self._goal_callback, goal_request.goal)
               ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
@act_accepted
  File "$Lrclpy/action/server.py", line 449, in _execute_goal_request
    await await_or_execute(self._handle_accepted_callback, goal_handle)
@act_accepted2
  File "$Lrclpy/action/server.py", line 270, in default_handle_accepted_callback
    goal_handle.execute()
    ~~~~~~~~~~~~~~~~~~~^^
@act_accepted3
  File "$Lrclpy/action/server.py", line 211, in execute
    self._action_server.notify_execute(self, execute_callback)
    ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^
@act_no_work
  File "$Lrclpy/action/server.py", line 680, in notify_execute
    if self._execute_callback is None:
       ^^^^^^^^^^^^^^^^^^^^^^
@act_cancel
  File "$Lrclpy/action/server.py", line 640, in execute
    await self._execute_cancel_request(taken_data['cancel'])
@act_cancel2
  File "$Lrclpy/action/server.py", line 504, in _execute_cancel_request
    response = await await_or_execute(self._cancel_callback, goal_handle)
               ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
@act_work
  File "$Lrclpy/action/server.py", line 461, in _execute_goal
    execute_result = await await_or_execute(execute_callback, goal_handle)
                     ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
@act_news
  File "$Lrclpy/action/server.py", line 215, in publish_feedback
    raise TypeError()
@act_send
  File "$Lrclpy/action/client.py", line 583, in send_goal_async
    raise TypeError(
        f'Expected goal type ({type(self._action_type.Goal)}) but received ({type(goal)})')
@act_feedback
  File "$Lrclpy/action/client.py", line 462, in execute
    await await_or_execute(self._feedback_callbacks[goal_uuid], feedback_msg)
'''
# The same for the library of Python, copied from the output of a real computer.
MORE = r'''
@signature
  File "/usr/lib/python3.14/inspect.py", line 3323, in signature
    return Signature.from_callable(obj, follow_wrapped=follow_wrapped,
           ~~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
                                   globals=globals, locals=locals, eval_str=eval_str,
                                   ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
                                   annotation_format=annotation_format)
                                   ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "/usr/lib/python3.14/inspect.py", line 3038, in from_callable
    return _signature_from_callable(obj, sigcls=cls,
                                    follow_wrapper_chains=follow_wrapped,
                                    globals=globals, locals=locals, eval_str=eval_str,
                                    annotation_format=annotation_format)
@signature3
  File "/usr/lib/python3.14/inspect.py", line 2436, in _signature_from_callable
    raise TypeError('{!r} is not a callable object'.format(obj))
@signature2
  File "/usr/lib/python3.14/inspect.py", line 2444, in _signature_from_callable
    return _signature_bound_method(sig)
  File "/usr/lib/python3.14/inspect.py", line 2039, in _signature_bound_method
    raise ValueError('invalid method signature')
@event
  File "/usr/lib/python3.14/threading.py", line 670, in wait
    signaled = self._cond.wait(timeout)
  File "/usr/lib/python3.14/threading.py", line 369, in wait
    waiter.acquire()
    ~~~~~~~~~~~~~~^^
'''
_places = {}


def places(names):
    """The text of these places. A name can also be the text itself."""
    if not _places:
        for part in ('\n' + FRAMES.strip('\n') + '\n' + MORE.strip('\n')).split('\n@')[1:]:
            name, _, lines = part.partition('\n')
            _places[name] = lines.replace('$L', LIB) + '\n'
    return ''.join(n if n[0] == ' ' else _places[n] for n in names)


def inner(e, *names, cut=None):
    """Notes the places in rclpy that an error has passed after the last line of the learner. cut: the
    error came before the callback itself, so the way through the executor ends there."""
    e._inner = names
    e._cut = cut
    return e


# Which places stand for a callback of each kind.
KINDS = {'timer': ('timer', 'await'), 'guard': ('guard', 'await'), 'sub': ('sub', 'await'), 'service': ('service', 'await'),
         'goal': ('waitable', 'act_goal', 'act_goal2', 'await'), 'cancel': ('waitable', 'act_cancel', 'act_cancel2', 'await'),
         'news': ('waitable', 'act_feedback', 'await')}


def way(e):
    """The frames of an error: those of the learner as they are, those of the simulator as in the original."""
    tb = e.__traceback__
    items = []
    steps = list(zip(traceback.walk_tb(tb), traceback.extract_tb(tb)))
    direct = False
    for i, ((f, _), s) in enumerate(steps):
        if not s.filename.startswith(HOME):
            if not s.filename.startswith('<frozen') and '/python3' not in s.filename.replace('/site-packages', '') or '/home/' in s.filename:
                s.name = s.name.replace('__ainit__', '__init__')
                items.append(s)
            continue
        file, name, mine = s.filename[len(HOME):], s.name, f.f_locals
        many = '_m' if hasattr(mine.get('self'), '_busy') else ''
        got = ()
        if file == 'rclpy/__init__.py':
            got = {'spin': ('spin',), 'spin_once': ('spin_node_once',), 'spin_until_future_complete': ('spin_future',), 'create_node': ('create_node',), 'shutdown': ('shutdown', 'shutdown2')}.get(name, ())
        elif file == 'rclpy/executors.py':
            if name == 'spin':
                got, direct = ('x_spin',), True
            elif name == 'spin_once' and not direct:
                got = ('once' + many,)
            elif name == 'spin_until_future_complete':
                got = ('x_future' if mine.get('timeout_sec') is None else 'x_future_left',)
            elif name == 'spin_once_until_future_complete':
                got = ('once_future' + many,)
            elif name == '_next' and not any(x[1].name == '_run' for x in steps[i:]):
                got = ('wait' + many, 'wait2', 'subs' if '_inner' in e.__dict__ else 'ended' if type(e).__name__ == 'ExternalShutdownException' else 'wait3')
            elif name in ('_run', '_start') and 'e' in mine:
                many = hasattr(mine['self'], '_busy')
                got = ('raise_m', 'raise_m2') if many else ('raise',) if isinstance(e, Exception) else ('run', 'run2')
                kind = mine['e']._role()
                cut = getattr(e, '_cut', None)
                got += ('task',) if kind == 'client' else ('step',) if cut == 'step' else ('step', 'handler') if cut else ('step', 'handler') + KINDS[kind]
        elif file == 'rclpy/node.py':
            got = {'call': ('call_wait', 'event'), 'wait_for_service': ('wait_service',)}.get(name, ()) if isinstance(e, KeyboardInterrupt) else ()
        elif file == 'rclpy/action/__init__.py' and name == 'wait_for_server' and isinstance(e, KeyboardInterrupt):
            got = ('wait_server',)
        if got:
            items.append(places(got))
    if getattr(e, '_inner', None) and e._inner != ('subs',):
        items.append(places(e._inner))
    return items


def format_exc(e, seen=None, lead=()):
    seen = seen or set()
    seen.add(id(e))
    text = ''
    cause = e.__cause__ or (None if e.__suppress_context__ else e.__context__)
    if cause is not None and id(cause) not in seen and not isinstance(cause, (StopIteration, GeneratorExit)):
        text = format_exc(cause, seen)
        text += '\nThe above exception was the direct cause of the following exception:\n\n' if e.__cause__ else '\nDuring handling of the above exception, another exception occurred:\n\n'
    items = [places(lead), *way(e)] if lead else way(e)
    frames = [x for x in items if not isinstance(x, str)]
    begin = ''
    if frames and cur is not None and cur.start and frames[0].filename == cur.start['path']:
        begin, rest, e = through_script(cur.start, frames, e)
        items = [x for x in items if isinstance(x, str) or any(x is y for y in rest)]
    if begin or items:
        text += 'Traceback (most recent call last):\n' + begin
        while items:
            n = next((i for i, x in enumerate(items) if isinstance(x, str)), len(items))
            text += ''.join(traceback.StackSummary.from_list(items[:n]).format(colorize=False)) + ''.join(items[n:n + 1])
            items = items[n + 1:]
    if isinstance(e, ImportError) and e.name == 'rclpy':
        e.name_from = None    # the original has not loaded rclpy.node at that point, so Python suggests nothing
    # With the traceback, Python can also suggest a name: "Did you mean: 'self.pub'?"
    return text + ''.join(traceback.TracebackException(type(e), e, e.__traceback__).format_exception_only(colorize=False)).replace(HOME, LIB)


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

ATTRS = {'spin', 'spin_once', 'spin_until_future_complete', 'spin_until_complete', 'sleep', 'sleep_for', 'sleep_until', 'wait_for_service', 'wait_for_server', 'wait_for_message', 'wait_for_all_acked', 'wait_for_services', 'call', 'send_goal', 'lookup_transform',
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
    if name == 'wait' and not isinstance(recv, ast.Constant):    # of an event or a process, whatever its name is
        return True
    if name == 'join' and not isinstance(recv, ast.Constant):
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
        if cur is not None and name.split('.')[0] == 'yaml':
            cur.own.add(name)    # programs teach it types of their own, and the next program must not know them
        if name in RCLPY_ONLY:
            raise ImportError(f'the real ROS 2 has the module {name}, but this lab does not', name=name)
        return None


# Modules of the original that nobody has asked for here yet. An honest word is better than "No module named".
RCLPY_ONLY = {f'rclpy.{m}' for m in ('logging_service', 'parameter_service',
                                     'service_introspection', 'time_source', 'topic_endpoint_info', 'type_description_service', 'type_support',
                                     'waitable', 'action.graph', 'lifecycle.managed_entity', 'lifecycle.node', 'lifecycle.publisher')}


class Lacking:
    """Stands in a class for something that the original has and this lab does not."""
    def __set_name__(self, owner, name):
        self.name = f'{owner.__name__}.{name}'

    def __get__(self, obj, cls=None):
        raise NotImplementedError(f'the real ROS 2 has {self.name}, but this lab does not')


def lacks(cls, names):
    for n in names.split():
        x = Lacking()
        x.__set_name__(cls, n)
        setattr(cls, n, x)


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
        home = next((p for p in cur.env.get('AMENT_PREFIX_PATH', '').split(':') if p.endswith('/' + parts[0])), '')
        spec = importlib.machinery.ModuleSpec(name, InterfaceLoader(), origin=f"{home + '/lib/python3.14/site-packages/' if home else LIB}{'/'.join(parts)}/__init__.py", is_package=len(parts) == 1)
        spec.has_location = True
        return spec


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
            c._signal(sig)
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


def fit(f, v, cls):
    """What a message does since Iron when it does not check: it takes almost
    anything. The mistake shows only when the message is sent."""
    if not f.get('arr'):
        return v
    t = f['type']
    if t in CODE and not isinstance(v, array.array):
        try:
            return array.array(CODE[t], v)
        except (TypeError, OverflowError) as e:
            code = f"self._{f['name']} = array.array('{CODE[t]}', value)"
            at = code.index('array')
            raise rt.inner(e, f"  File \"{rt.LIB}{cls.__module__.replace('.', '/')}.py\", line 217, in {f['name']}\n    {code}  # type: ignore[assignment]\n    {' ' * at}{'~' * 11}{'^' * (len(code) - at - 11)}\n")
    return list(v) if hasattr(v, '__iter__') and not isinstance(v, (list, array.array)) else v


def snake(name):
    return re.sub('([a-z0-9])([A-Z])', r'\1_\2', re.sub('(.)([A-Z][a-z]+)', r'\1_\2', name)).lower()


def source(full):
    """The name of the file that the original generates for a type: _twist, _add_two_ints."""
    _, kind, name = full.split('/')
    return '_' + snake(re.sub('_(Request|Response|Goal|Result|Feedback|Event)$', '', name) if kind != 'msg' else name)


def foreign(cls):
    """Something else stands where a message of this class has to be."""
    pkg, kind, _ = cls._type.split('/')
    mod = f'{pkg}.{kind}.{source(cls._type)}'
    abort(cls.__new__(cls), -5, f'strncmp("{mod}", (char *)PyUnicode_1BYTE_DATA(module_attr), {len(mod)}) == 0')


def abort(m, i, test):
    pkg, kind, name = m._type.split('/')
    low = snake(name)
    file = source(m._type)[1:]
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
        if lo == 0 and x < 0:
            raise OverflowError("can't convert negative int to unsigned" if t == 'uint64' else "can't convert negative value to unsigned int")
        if not -(1 << 63) <= x < 1 << 64:
            raise OverflowError('int too big to convert' if '64' in t else 'Python int too large to convert to C long')
        return x if lo <= x <= hi else (x - lo) % (1 << WRAP[t]) + lo
    if t == 'bool':
        return x if isinstance(x, bool) else abort(m, i, f'PyBool_Check({item})')
    if t == 'byte':
        return x[0] if isinstance(x, (bytes, bytearray)) else abort(m, i, f'PyBytes_Check({item})')
    if t in ('string', 'wstring'):
        return x if isinstance(x, str) else abort(m, i, f'PyUnicode_Check({item})')
    if not isinstance(x, get(t)):
        foreign(get(t))
    return to_wire(x)


def one_ok(t, x):
    return isinstance(x, float) if t in FLOAT else isinstance(x, int) if t in INT else isinstance(x, bytes) if t == 'byte' else isinstance(x, bool) if t == 'bool' else isinstance(x, str) if prim(t) else isinstance(x, get(t))


class Message:
    __slots__ = ()

    def __setattr__(self, k, v):
        f = self._by.get(k)
        if f is None:
            raise AttributeError(f"'{type(self).__name__}' object has no attribute '{k}' and no __dict__ for setting new attributes", name=k, obj=self)
        object.__setattr__(self, k, check(f, v) if self._check_fields else fit(f, v, type(self)))

    def __repr__(self):
        # As in the original: a list of numbers without the word "array" around it.
        def show(v):
            return repr(list(v)) if isinstance(v, array.array) else repr(v)
        return f"{self._pyname}({', '.join(f'{n}={show(getattr(self, n))}' for n in self._by)})"

    def __eq__(self, o):
        return type(self) is type(o) and all(getattr(self, n) == getattr(o, n) for n in self._by)

    __hash__ = None

    @classmethod
    def get_fields_and_field_types(cls):
        def kind(f):
            t, a = f['type'].replace('/msg/', '/').replace('float64', 'double').replace('float32', 'float'), f.get('arr')
            return t if not a else f"{t}[{a['n']}]" if a['fixed'] else f"sequence<{t}, {a['n']}>" if a.get('bound') else f'sequence<{t}>'
        return {f['name']: kind(f) for f in cls._fields}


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
            put(self, n, default(f) if v is None else check(f, v) if on else fit(f, v, type(self)))
    __init__.__qualname__ = f'{name}.__init__'
    return __init__


def meta(d, mod):
    """In the original, every class of a message has a class of its own, and people see its name."""
    return type(f"Metaclass_{d['name']}", (type,), {'__module__': mod})


def get(full):
    c = _cache.get(full)
    if c is None:
        d = rt.types[full]
        if d['kind'] == 'msg' or d.get('part'):
            c = make(full, d)
        else:
            what, parts = ('Service', ('Request', 'Response')) if d['kind'] == 'srv' else ('Action', ('Goal', 'Result', 'Feedback'))
            parts = {p: make(f'{full}_{p}', rt.types[f'{full}_{p}']) for p in parts}
            file = source(full)
            line = 600 + 4 * sum(len(p._fields) for p in parts.values())
            why = f'{what} classes can not be instantiated'

            def __init__(self):
                raise rt.inner(NotImplementedError(why), f"  File \"{rt.LIB}{d['pkg']}/{d['kind']}/{file}.py\", line {line}, in __init__\n    raise NotImplementedError('{why}')\n")
            __init__.__qualname__ = f"{d['name']}.__init__"
            mod = f"{d['pkg']}.{d['kind']}.{file}"
            c = meta(d, mod)(d['name'], (), {'__init__': __init__, '__module__': mod, '_type': full, '_kind': d['kind'], **parts})
        _cache[full] = c
    return c


def make(full, d):
    names = [f['name'] for f in d['fields']] + ['_check_fields']
    by = {f['name']: f for f in d['fields']}
    mod = f"{d['pkg']}.{d['kind']}.{source(full)}"
    ns = {'__slots__': names, '__init__': _init(d['name'], by), '_fields': d['fields'], '_by': by, '_type': full, '_kind': 'msg',
          '_pyname': f"{d['pkg']}.{d['kind']}.{d['name']}", '__module__': mod}
    for k in d.get('consts', []):
        ns[k['name']] = float(k['value']) if k['type'] in FLOAT else bytes([int(k['value'])]) if k['type'] == 'byte' else k['value']
    return meta(d, mod)(d['name'], (Message,), ns)


def to_wire(m):
    r = {}
    for i, f in enumerate(m._fields):
        v = getattr(m, f['name'])
        t = f['type']
        if f.get('arr') and not hasattr(v, '__iter__'):
            raise rt.inner(TypeError(f"expected a sequence in '{f['name']}'"), 'publish')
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
    if ctx._started:
        raise _rt.inner(RuntimeError('Context.init() must only be called once'), 'init', 'init2', 'init3')
    ctx._signals = getattr(signal_handler_options, 'name', 'ALL')
    ctx._start()
    return InitContextManager(ctx)


def ok(*, context=None):
    return (context or get_default_context()).ok()


def shutdown(*, context=None, uninstall_handlers=None):
    # After Ctrl+C this is allowed, unlike in Jazzy and Humble. Only a second call is a mistake.
    (context or get_default_context()).shutdown()
    _rt.cur.executor = None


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
        raise _rt.inner(RuntimeError('Context must be initialized a GuardCondition can be created'), 'no_executor', 'no_executor2', 'no_executor3', 'no_executor4', 'no_executor5')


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
from rclpy.parameter import Parameter  # noqa: E402,F401
#=== rclpy/exceptions.py
class NotInitializedException(Exception):
    def __init__(self, message=None):
        super().__init__(f'rclpy.init() has not been called. msg:{message}' if message else 'rclpy.init() has not been called.')


class NameValidationException(Exception):
    def __init__(self, name_type, name, error_msg, invalid_index):
        super().__init__(f"Invalid {name_type}: {error_msg}:\n  '{name}'\n   {' ' * invalid_index}^")


class InvalidNamespaceException(NameValidationException):
    def __init__(self, name, error_msg, invalid_index):
        super().__init__('namespace', name, error_msg, invalid_index)


class InvalidNodeNameException(NameValidationException):
    def __init__(self, name, error_msg, invalid_index):
        super().__init__('node name', name, error_msg, invalid_index)


class InvalidTopicNameException(NameValidationException):
    def __init__(self, name, error_msg, invalid_index):
        super().__init__('topic name', name, error_msg, invalid_index)


class InvalidServiceNameException(NameValidationException):
    def __init__(self, name, error_msg, invalid_index):
        super().__init__('service name', name, error_msg, invalid_index)


class ParameterException(Exception):
    def __init__(self, error_msg, parameters):
        super().__init__(f'{error_msg}: {parameters}')


class ParameterNotDeclaredException(ParameterException):
    def __init__(self, parameters):
        super().__init__('Invalid access to undeclared parameter(s)', parameters)


class ParameterAlreadyDeclaredException(ParameterException):
    def __init__(self, parameters):
        super().__init__('Parameter(s) already declared', parameters)


class InvalidParameterException(ParameterException):
    def __init__(self, parameter_name):
        super().__init__('Invalid parameter name', parameter_name)


class InvalidParameterTypeException(ParameterException):
    def __init__(self, desired, expected):
        super().__init__(f"Trying to set parameter '{desired.name}' to '{desired.value}' of type '{desired.type_.name}', expecting type '{expected}'", desired.name)


class InvalidParameterValueException(ParameterException):
    def __init__(self, parameter, value, reason):
        super().__init__(f'Invalid parameter value ({value}) for parameter. Reason: {reason}', parameter)


class ParameterImmutableException(ParameterException):
    def __init__(self, parameter_name):
        super().__init__('Attempted to modify read-only parameter', parameter_name)


class ParameterUninitializedException(ParameterException):
    def __init__(self, parameter_name):
        super().__init__(f"The parameter '{parameter_name}' is not initialized", parameter_name)


class InvalidHandle(Exception):
    pass


class ROSInterruptException(Exception):
    def __init__(self):
        super().__init__('rclpy.shutdown() has been called')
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
        if not self._started:
            raise _rt.inner(RuntimeError('Context must be initialized before it can be shutdown'), 'shutdown3')
        self._stop()
        self._started = False

    def _stop(self):
        if self._stopped:
            return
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

    def _signal(self, sig):
        # With SignalHandlerOptions.NO, the program itself has to deal with Ctrl+C, and ROS 2 goes on.
        if self.ok() and getattr(self, '_signals', 'ALL') in (sig, 'ALL'):
            self._stop()

    def __enter__(self):
        return self

    def __exit__(self, *e):
        self.try_shutdown()


def get_default_context(*, shutting_down=False):
    p = _rt.cur
    if not hasattr(p, 'context'):
        p.context = Context()
    return p.context
#=== rclpy/signals.py
from enum import Enum


class SignalHandlerOptions(Enum):
    NO = 0
    SIGINT = 1
    SIGTERM = 2
    ALL = 3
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


    def remove_done_callback(self, cb):
        n = len(self._cbs)
        self._cbs = [c for c in self._cbs if c != cb]
        return n - len(self._cbs)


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
            if isinstance(node, type):    # rclpy.spin(Talk) and not rclpy.spin(Talk())
                raise _rt.inner(TypeError("'property' object is not iterable"), 'subs')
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
        try:
            e = await self._next(timeout_sec)
        except ExternalShutdownException:    # the original with several threads keeps quiet about it, too
            return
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
from enum import Enum, IntEnum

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
        self.liveliness = LivelinessPolicy(liveliness) if liveliness is not None else LivelinessPolicy.SYSTEM_DEFAULT
        self.liveliness_lease_duration = liveliness_lease_duration or Duration()
        self.avoid_ros_namespace_conventions = avoid_ros_namespace_conventions

    def __eq__(self, other):
        return isinstance(other, QoSProfile) and str(self) == str(other)

    __hash__ = None

    def _wire(self):
        inf = lambda d: None if d is Infinite or d.nanoseconds == 0 else d.nanoseconds / 1e6  # noqa: E731
        q = {'reliability': 'best_effort' if self.reliability == ReliabilityPolicy.BEST_EFFORT else 'reliable',
             'durability': 'transient_local' if self.durability == DurabilityPolicy.TRANSIENT_LOCAL else 'volatile',
             'history': 'keep_all' if self.history == HistoryPolicy.KEEP_ALL else 'keep_last', 'depth': self.depth}
        if inf(self.deadline) is not None:
            q['deadline'] = inf(self.deadline)
        return q

    def __str__(self):
        names = ('history', 'depth', 'reliability', 'durability', 'lifespan', 'deadline', 'liveliness', 'liveliness_lease_duration', 'avoid_ros_namespace_conventions')
        return f"{type(self).__name__}({', '.join(f'{n}={getattr(self, n)}' for n in names)})"


class QoSPolicyKind(IntEnum):
    INVALID = 1
    DURABILITY = 2
    DEADLINE = 4
    LIVELINESS = 8
    RELIABILITY = 16
    HISTORY = 32
    LIFESPAN = 64
    DEPTH = 128
    LIVELINESS_LEASE_DURATION = 256
    AVOID_ROS_NAMESPACE_CONVENTIONS = 512


def qos_policy_name_from_kind(policy_kind):
    return QoSPolicyKind(policy_kind).name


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
qos_profile_rosout_default = QoSProfile(depth=1000, durability=DurabilityPolicy.TRANSIENT_LOCAL)


class QoSPresetProfiles(Enum):
    DEFAULT = qos_profile_default
    SYSTEM_DEFAULT = qos_profile_system_default
    SENSOR_DATA = qos_profile_sensor_data
    SERVICES_DEFAULT = qos_profile_services_default
    PARAMETERS = qos_profile_parameters
    PARAMETER_EVENTS = qos_profile_parameter_events
    ACTION_STATUS_DEFAULT = qos_profile_action_status_default
    BEST_AVAILABLE = qos_profile_best_available
    ROSOUT_DEFAULT = qos_profile_rosout_default

    @classmethod
    def short_keys(cls):
        return [k.lower() for k in cls.__members__]

    @classmethod
    def get_from_short_key(cls, name):
        return cls[name.upper()].value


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

    def __str__(self):
        return 'Infinite' if self._ns == 9223372036854775807 else f'{self._ns} nanoseconds'

    def __eq__(self, o):
        return self._ns == o._ns if isinstance(o, Duration) else NotImplemented

    def __lt__(self, o):
        return self._ns < o._ns if isinstance(o, Duration) else NotImplemented

    def __le__(self, o):
        return self._ns <= o._ns if isinstance(o, Duration) else NotImplemented

    def __gt__(self, o):
        return self._ns > o._ns if isinstance(o, Duration) else NotImplemented

    def __ge__(self, o):
        return self._ns >= o._ns if isinstance(o, Duration) else NotImplemented

    def __add__(self, o):
        return Duration(nanoseconds=self._ns + o._ns) if isinstance(o, Duration) else NotImplemented

    def __sub__(self, o):
        return Duration(nanoseconds=self._ns - o._ns) if isinstance(o, Duration) else NotImplemented

    def __mul__(self, k):
        return Duration(nanoseconds=int(self._ns * k)) if isinstance(k, (int, float)) else NotImplemented

    __hash__ = None


Infinite = Duration(nanoseconds=9223372036854775807)
#=== rclpy/time.py
from rclpy.clock_type import ClockType
from rclpy.duration import S, Duration


class Time:
    def __init__(self, *, seconds=0, nanoseconds=0, clock_type=ClockType.SYSTEM_TIME):
        if seconds < 0:
            raise ValueError('Seconds value must not be negative')
        if nanoseconds < 0:
            raise ValueError('Nanoseconds value must not be negative')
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

    def to_datetime(self):
        from datetime import datetime
        if self.clock_type not in (ClockType.ROS_TIME, ClockType.SYSTEM_TIME):
            raise TypeError("Time object's clock type should be either ROS_TIME or SYSTEM_TIME")
        return datetime.fromtimestamp(self._ns / S)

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
        if self.clock_type != o.clock_type:
            raise TypeError("Can't compare times with different clock types")
        return self._ns - o._ns

    def __eq__(self, o):
        return self._cmp(o) == 0 if isinstance(o, Time) else NotImplemented

    def __lt__(self, o):
        return self._cmp(o) < 0 if isinstance(o, Time) else NotImplemented

    def __le__(self, o):
        return self._cmp(o) <= 0 if isinstance(o, Time) else NotImplemented

    def __gt__(self, o):
        return self._cmp(o) > 0 if isinstance(o, Time) else NotImplemented

    def __ge__(self, o):
        return self._cmp(o) >= 0 if isinstance(o, Time) else NotImplemented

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
import sys as _sys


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
        if not isinstance(message, str):
            import sys
            f = sys._getframe(1)
            name = f.f_code.co_name if f.f_code.co_filename.startswith(_rt.HOME) else None
            f = f.f_back if name else f
            c = f.f_code
            raise _rt.inner(TypeError(f"""rclpy_logging_rcutils_log(): incompatible function arguments. The following argument types are supported:
    1. (arg0: typing.SupportsInt, arg1: str, arg2: str, arg3: str, arg4: str, arg5: typing.SupportsInt) -> None

Invoked with: {severity!r}, {self.name!r}, {message!r}, {c.co_name.replace('__ainit__', '__init__')!r}, {c.co_filename!r}, {f.f_lineno}"""), *([f'log_{name}'] if name else []), 'log')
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
        node = _rt.cur.nodes.get(self._nid)
        if node and not node.context.ok():
            _sys.stderr.write("Failed to publish log message to rosout: publisher's context is invalid, at ./src/rcl/publisher.c:427\n")
        return True

    def debug(self, message, **kw):
        return self.log(message, LoggingSeverity.DEBUG, **kw)

    def info(self, message, **kw):
        return self.log(message, LoggingSeverity.INFO, **kw)

    def warning(self, message, **kw):
        return self.log(message, LoggingSeverity.WARN, **kw)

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
from enum import IntEnum

import n2r_rt as _rt


class Parameter:
    class Type(IntEnum):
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
                for kind, t in ((bytes, cls.BYTE_ARRAY), (bool, cls.BOOL_ARRAY), (int, cls.INTEGER_ARRAY), (float, cls.DOUBLE_ARRAY), (str, cls.STRING_ARRAY)):
                    if all(isinstance(x, kind) for x in v):    # so an empty list is a list of bytes, as in the original
                        return t
                raise _rt.inner(TypeError(f"The given value is not a list of one of the allowed types '{v}'."), 'param', 'param_infer', 'param_infer2')
            raise _rt.inner(TypeError(f"The given value is not one of the allowed types '{v}'."), 'param', 'param_infer', 'param_infer3')

    def __init__(self, name, type_=None, value=None):
        self._name = name
        self._type = Parameter.Type.from_parameter_value(value) if type_ is None else type_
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


def parameter_dict_from_yaml_file(parameter_file, use_wildcard=False, target_nodes=None, namespace=''):
    """{name: parameter as a message} from a file as ros2 run --params-file takes it."""
    from yaml import safe_load
    with open(parameter_file) as f:
        nodes = safe_load(f.read()) or {}
    found = {}

    def spread(d, at=''):
        for k, v in d.items():
            if isinstance(v, dict):
                yield from spread(v, f'{at}{k}.')
            else:
                yield f'{at}{k}', v
    want = target_nodes and [n.strip('/') for n in target_nodes]
    for name, body in nodes.items():
        if name == '/**' and not (use_wildcard or not want) or want and name != '/**' and name.strip('/') not in want:
            continue
        if not isinstance(body, dict) or 'ros__parameters' not in body:
            raise RuntimeError(f'YAML file is not a valid ROS parameter file for node {name}')
        for k, v in spread(body['ros__parameters']):
            k = f'{namespace}.{k}' if namespace else k
            found[k] = Parameter(k, value=v).to_parameter_msg()
    if want and not found:
        raise RuntimeError(f'Param file does not contain any valid parameters for nodes: {target_nodes}')
    return found


def parameter_value_to_python(v):
    return {0: None, 1: v.bool_value, 2: v.integer_value, 3: v.double_value, 4: v.string_value, 5: list(v.byte_array_value), 6: list(v.bool_array_value), 7: list(v.integer_array_value), 8: list(v.double_array_value), 9: list(v.string_array_value)}[v.type]
#=== rclpy/node.py
import collections
import inspect
import math
import re
import sys

import n2r_msgs as _msgs
import n2r_rt as _rt

from rclpy.callback_groups import MutuallyExclusiveCallbackGroup
from rclpy.clock import Clock, ROSClock
from rclpy.context import get_default_context
from rclpy.exceptions import (InvalidNodeNameException, InvalidParameterTypeException, InvalidParameterValueException, InvalidServiceNameException,
                              InvalidTopicNameException, NotInitializedException, ParameterAlreadyDeclaredException, ParameterNotDeclaredException,
                              ParameterUninitializedException)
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

    def _role(self):
        """What stands in a traceback for this kind of callback. See KINDS."""
        return self.kind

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


class _Events(Entity):
    """What the middleware reports about a publisher or a subscription. It exists only if somebody wants to know."""
    kind = 'timer'

    def __init__(self, owner, wanted, group):
        self._owner = owner
        self._q = collections.deque()
        kinds = [k for k in ('deadline', 'incompatible_qos', 'liveliness', 'message_lost', 'incompatible_type', 'matched') if getattr(wanted, k, None)]
        self._wanted = wanted
        if wanted is None:
            return
        if kinds:
            super().__init__(owner.node, group)
        d = owner.qos_profile._wire().get('deadline')
        _rt.post('events', e=owner._id, kinds=kinds, quiet=not wanted.use_default_callbacks, deadline=d if isinstance(d, (int, float)) and math.isfinite(d) else None)

    def _role(self):
        return 'guard'

    def push(self, m):
        self._q.append(m)
        self._changed()

    def _ready(self):
        return bool(self._q)

    def _take(self):
        from rclpy.event_handler import _info
        m = self._q.popleft()
        fn = getattr(self._wanted, m['kind'])
        self._loc = _lines(fn)
        return lambda: fn(_info(m['kind'], m['info'], isinstance(self._owner, Publisher)))


class Publisher(Entity):
    kind = 'pub'

    def __init__(self, node, msg_type, topic, q, group, events=None):
        super().__init__(node, group)
        self.msg_type = msg_type
        self.topic = topic
        self.qos_profile = q
        self.topic_name = node._resolve(topic)
        _rt.post('pub', n=node._id, e=self._id, topic=self.topic_name, type=msg_type._type, qos=q._wire())
        self._events = _Events(self, events, group)

    def _on(self, kind, m):
        self._events.push(m)

    def publish(self, msg):
        if isinstance(msg, bytes):
            from rclpy.serialization import deserialize_message
            msg = deserialize_message(msg, self.msg_type)
        if not isinstance(msg, self.msg_type):
            raise _rt.inner(TypeError(f'Expected {self.msg_type}, got {type(msg)}'), 'publish_type')
        try:
            d = _msgs.to_wire(msg)
        except OverflowError as e:
            raise _rt.inner(SystemError(f'<built-in method publish of pybind11_builtins.pybind11_detail_function_record_v1_system_libstdcpp_gxx_abi_1xxx_use_cxx11_abi_1 object at {id(self):#x}> returned a result with an exception set'), 'publish') from OverflowError(*e.args)
        _rt.post('publish', e=self._id, msg=d)

    def get_subscription_count(self):
        return next((t[3] for t in _rt.cur.graph['topics'] if t[0] == self.topic_name), 0)

    def assert_liveliness(self):
        pass

    @_rt.blocking
    async def wait_for_all_acked(self, timeout=None):
        # Here the network is fast, and nobody is far away.
        await _rt.sleep_ms(2)
        return True


class Subscription(Entity):
    kind = 'sub'

    def __init__(self, node, msg_type, topic, callback, q, group, raw=False, events=None):
        # First with one argument, then with two, like the original. Nothing is checked when a message arrives.
        for n in (1, 2):
            try:
                inspect.signature(callback).bind(*[None] * n)
                self._info = n == 2
                break
            except (TypeError, ValueError):
                pass
        else:
            raise _rt.inner(RuntimeError('Subscription callback should be either be callable with one argument(to get only the message) or two (to get message and message info)'),
                            'sub_make', 'sub_make2', 'sub_make3', 'sub_make4', 'sub_make5')
        super().__init__(node, group)
        self.msg_type = msg_type
        self.callback = callback
        self.qos_profile = q
        self.topic = topic
        self.topic_name = node._resolve(topic)
        self.raw = raw
        self._q = collections.deque(maxlen=q.depth or None)
        self._loc = _lines(callback)
        _rt.post('sub', n=node._id, e=self._id, topic=self.topic_name, type=msg_type._type, qos=q._wire())
        self._events = _Events(self, events, group)

    def _on(self, kind, m):
        if kind == 'event':
            return self._events.push(m)
        self._q.append((m['msg'], m.get('info')))
        self._changed()

    def _ready(self):
        return bool(self._q)

    def _take(self):
        d, info = self._q.popleft()
        msg = _msgs.from_wire(self.msg_type._type, d)
        if self.raw:
            from rclpy.serialization import serialize_message
            msg = serialize_message(msg)
        return (lambda: self.callback(msg, info)) if self._info else (lambda: self.callback(msg))

    def get_publisher_count(self):
        return next((t[2] for t in _rt.cur.graph['topics'] if t[0] == self.topic_name), 0)


class Timer(Entity):
    kind = 'timer'

    def __init__(self, node, period, callback, group, clock=None, autostart=True, rate=False):
        try:
            period = float(period)
        except (TypeError, ValueError) as e:
            raise _rt.inner(e, 'timer_period')
        super().__init__(node, group)
        self.callback = callback
        self._rate = rate    # a rate has a timer without a callback
        self._fits = None
        self._period = period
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
        f = self.callback
        if f is None and not self._rate:
            raise _rt.inner(UnboundLocalError("cannot access local variable 'arg_name' where it is not associated with a value"), 'take', 'timer_none', cut='step')
        if f is not self._fits:
            # The original looks at the function each time, because it may want to know about the timer.
            try:
                inspect.signature(f)
            except (TypeError, ValueError) as e:
                raise _rt.inner(e, 'take', 'timer_kind', 'timer_kind2', 'signature', 'signature2' if isinstance(e, ValueError) else 'signature3', cut='step')
            self._fits = f
        return f or (lambda: None)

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
            raise _rt.inner(TypeError(), 'send', 'send2', 'send3', cut='handler')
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
            mine = Parameter(m['name'], t, _typed(v))
            r, later = None, []
            for p in self.node._before_set([mine]):
                x = self.node._set_one(p, tell=False)
                if p.name == mine.name or r is None:
                    r = x
                if x.successful and (p.name != mine.name or p.value != mine.value):
                    later.append(p)
            _rt.post('param_res', rid=m['rid'], ok=r is None or r.successful, reason=r.reason if r else '')
            for p in later:    # what the first callbacks have changed or added
                _rt.post('param', n=self.node._id, name=p.name, value=_wire(p))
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
            raise _rt.inner(TypeError(), 'call_type')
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

    def _role(self):
        return 'guard'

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
            raise _rt.inner(NotInitializedException('cannot create node'), 'node', 'no_init')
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
            sys.stderr.write(f'{_rt.LIB}rclpy/node.py:183: RuntimeWarning: Failed to fini rosout publisher: rcl node implementation is invalid, at ./src/rcl/node.c:395\n  self.__node = _rclpy.Node(\n')
            e = _rt.inner(InvalidNodeNameException(name, why, bad.start() if bad else 0), 'node', 'node_name', 'node_name2')
            e.__context__ = _rt.inner(ValueError(f'invalid node name: {why}, at ./src/rcl/node.c:153'), 'c_node')
            raise e
        if not ns.startswith('/'):
            ns = '/' + ns
        self._name = name
        self._base = node_name
        self._ns = ns if ns == '/' else ns.rstrip('/')
        self._fq = f'/{name}' if self._ns == '/' else f'{self._ns}/{name}'
        self._id = _rt.new_id()
        self._entities = {k: [] for k in ('timer', 'sub', 'client', 'service', 'action', 'pub')}
        self._default_callback_group = MutuallyExclusiveCallbackGroup()
        self.executor = None
        self._clock = ROSClock()
        self._params = {}
        self._descs = {}
        self._pre_set = []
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

    @property
    def default_callback_group(self):
        return self._default_callback_group

    def _born(self, attr, *names):
        """A class of its own that forgets super().__init__() has none of the things of a node. The original
        then fails at the first one that it needs."""
        if '_id' not in self.__dict__:
            named = {'name': attr, 'obj': self} if attr != '_BaseNode__node' else {}
            raise _rt.inner(AttributeError(f"'{type(self).__name__}' object has no attribute '{attr}'", **named), *names)

    # ---- names ----
    def _resolve(self, name, kind='topic'):
        if not isinstance(name, str):
            e = TypeError(f"""rclpy_resolve_name(): incompatible function arguments. The following argument types are supported:
    1. (arg0: rclpy::Node, arg1: str, arg2: bool, arg3: bool) -> str

Invoked with: <rclpy._rclpy_pybind11.Node object at {id(self):#x}>, {name!r}, False, {kind not in ('topic', 'sub')}""")
            raise _rt.inner(e, *(('sub_handle', 'sub_resolve') if kind == 'sub' else ('pub', 'pub_resolve')), 'resolve')
        why, at = _name_fault(name)
        whole = why and 'repeated' in why    # this is only seen in the complete name
        if whole and name[0] != '/':
            name, at = '/' + name if self._ns == '/' else f'{self._ns}/{name}', at + 1 + (0 if self._ns == '/' else len(self._ns))
        if why:
            e = (InvalidTopicNameException if kind in ('topic', 'sub') else InvalidServiceNameException)(name, why, at)
            how = {'topic': ('pub', 'pub_from', 'pub_name'), 'sub': ('sub_handle', 'sub_from', 'sub_name'), 'service': ('srv', 'srv_name'), 'client': ('client', 'client_name')}[kind]
            raise _rt.inner(e, *how, 'full' if whole else 'topic', ('full2' if whole else 'topic2') if kind in ('topic', 'sub') else 'full3' if whole else 'service2')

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
        self._born('_logger', 'logger')
        return self._logger

    def get_clock(self):
        return self._clock

    def resolve_topic_name(self, topic, *, only_expand=False):
        return self._resolve(topic)

    resolve_service_name = resolve_topic_name

    # ---- entities ----
    def _type(self, t, kind, *names):
        is_ = getattr(t, '_kind', None)
        if is_ != kind and is_ and kind != 'action':
            what, not_ = ('message', 'service') if kind == 'msg' else ('service', 'message')
            raise _rt.inner(RuntimeError(f'The {what} type provided is not valid ({t}), this might be a {not_} or action'), *names[:-1], kind + '_other')
        if is_ != kind:
            try:
                getattr(t, '_TYPE_SUPPORT')
            except AttributeError as e:
                why = e.args[0]
            raise _rt.inner(AttributeError(f'{why} This might be a ROS 1 message type but it should be a ROS 2 message type. Make sure to source your ROS 2 workspace after your ROS 1 workspace.'), *names, 'support')

    def _depth(self, q, place):
        try:
            return _qos(q)
        except TypeError as e:
            raise _rt.inner(e, place, 'qos')

    def create_publisher(self, msg_type, topic, qos_profile, *, callback_group=None, event_callbacks=None, qos_overriding_options=None, publisher_class=None):
        q = self._depth(qos_profile, 'pub_qos')
        self._born('_default_callback_group', 'pub_group', 'group')
        self._resolve(topic)
        self._type(msg_type, 'msg', 'pub', 'pub_type', 'msg_type')
        return Publisher(self, msg_type, topic, q, callback_group, event_callbacks)

    def create_subscription(self, msg_type, topic, callback, qos_profile, *, callback_group=None, event_callbacks=None, qos_overriding_options=None, raw=False, content_filter_options=None):
        q = self._depth(qos_profile, 'sub_qos')
        self._born('_default_callback_group', 'sub_group', 'group')
        self._resolve(topic, 'sub')
        self._type(msg_type, 'msg', 'sub_handle', 'sub_type', 'msg_type')
        return Subscription(self, msg_type, topic, callback, q, callback_group, raw, event_callbacks)

    def create_service(self, srv_type, srv_name, callback, *, qos_profile=None, callback_group=None):
        self._type(srv_type, 'srv', 'srv', 'srv_type', 'srv_type2')
        self._born('_BaseNode__node', 'srv', 'srv_handle', 'handle')
        self._resolve(srv_name, 'service')
        return Service(self, srv_type, srv_name, callback, callback_group)

    def create_client(self, srv_type, srv_name, *, qos_profile=None, callback_group=None):
        self._born('_default_callback_group', 'client_group', 'group')
        self._type(srv_type, 'srv', 'client', 'client_type', 'srv_type2')
        self._resolve(srv_name, 'client')
        return Client(self, srv_type, srv_name, callback_group)

    def create_timer(self, timer_period_sec, callback, callback_group=None, clock=None, autostart=True):
        if '_id' not in self.__dict__:
            float(timer_period_sec)
            self._born('_default_callback_group', 'timer_group', 'group')
        return Timer(self, timer_period_sec, callback, callback_group, clock, autostart)

    def create_rate(self, frequency, clock=None):
        if frequency <= 0:
            raise ValueError('frequency must be > 0')
        from rclpy.callback_groups import ReentrantCallbackGroup
        return Rate(Timer(self, 1.0 / frequency, None, ReentrantCallbackGroup(), rate=True))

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
    clients = property(lambda s: iter(s._entities['client']))
    services = property(lambda s: iter(e for e in s._entities['service'] if isinstance(e, Service)))

    # ---- parameters ----
    def declare_parameter(self, name, value=None, descriptor=None, ignore_override=False):
        if value is None and not descriptor:
            raise _rt.inner(TypeError(f"""when declaring parameter named '{name}', declaring a parameter only providing its name is not allowed. You have to either:
\t- Pass a name and a default value different to "PARAMETER NOT SET" (and optionally a descriptor).
\t- Pass a name and a parameter type.
\t- Pass a name and a descriptor with `dynamic_typing=True"""), 'param', 'param_only')
        if value is None and not descriptor.dynamic_typing:
            raise _rt.inner(ValueError('Cannot declare a statically typed parameter with default value of type PARAMETER_NOT_SET'), 'param', 'param_none')
        self._born('_parameter_overrides', 'param', 'param_over')
        if name in self._params:
            raise _rt.inner(ParameterAlreadyDeclaredException([name]), 'param', 'param_twice')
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
                raise _rt.inner(InvalidParameterTypeException(q, want.name), 'param', 'param_common', 'param_kind')
            p = q
        why = self._range(p, descriptor)
        if why:
            raise _rt.inner(InvalidParameterValueException(name, p.value, why), 'param', 'param_common', 'param_value')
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
        self._born('_parameters', 'param_own', 'param_own2')
        if name not in self._params:
            if self._allow:
                return Parameter(name, Parameter.Type.NOT_SET, None)
            raise _rt.inner(ParameterNotDeclaredException(name), 'param_get')
        d = self._descs.get(name)
        if self._params[name].type_ == Parameter.Type.NOT_SET and not (d and d.dynamic_typing):
            raise _rt.inner(ParameterUninitializedException(name), 'param_unset')
        return self._params[name]

    def get_parameters(self, names):
        return [self.get_parameter(n) for n in names]

    def get_parameter_or(self, name, alternative=None):
        return self._params.get(name) or alternative or Parameter(name, Parameter.Type.NOT_SET, None)

    def get_parameters_by_prefix(self, prefix):
        pre = prefix + '.' if prefix else ''
        return {k[len(pre):]: v for k, v in self._params.items() if k.startswith(pre)}

    def describe_parameters(self, names):
        return [self.describe_parameter(n) for n in names]

    def get_parameter_type(self, name):
        return self.get_parameter(name).type_.value

    def get_parameter_types(self, names):
        return [self.get_parameter_type(n) for n in names]

    def list_parameters(self, prefixes, depth):
        from rcl_interfaces.msg import ListParametersResult
        if not isinstance(prefixes, list):
            raise TypeError('The prefixes argument must be a list')
        near = lambda s: depth == 0 or s.count('.') < depth
        names = [n for n in self._params if (near(n) if not prefixes else any(n == p or n.startswith(p + '.') and near(n[len(p) + 1:]) for p in prefixes))]
        return ListParametersResult(names=names, prefixes=sorted({n.rpartition('.')[0] for n in names if '.' in n}))

    def describe_parameter(self, name):
        from rcl_interfaces.msg import ParameterDescriptor
        return self._descs.get(name) or ParameterDescriptor(name=name, type=self.get_parameter(name).type_.value)

    def set_parameters(self, parameters):
        for p in parameters:
            if p.name not in self._params and not self._allow:
                # The original has used up the name before it prints it.
                raise _rt.inner(ParameterNotDeclaredException([]), 'param_set', 'param_set2', 'param_set3')
        return [self._set_one(p) for p in self._before_set(parameters)]

    def _before_set(self, parameters):
        """The first callbacks may change the list, or add to it."""
        l = list(parameters)
        for cb in list(self._pre_set):
            l = cb(l)
            if l is None:
                raise TypeError("'NoneType' object is not iterable")
        return l

    def set_parameters_atomically(self, parameters):
        from rcl_interfaces.msg import SetParametersResult
        for r in self.set_parameters(parameters):
            if not r.successful:
                return r
        return SetParametersResult(successful=True)

    def add_on_set_parameters_callback(self, callback):
        self._on_set.insert(0, callback)

    def add_pre_set_parameters_callback(self, callback):
        self._pre_set.insert(0, callback)

    def add_post_set_parameters_callback(self, callback):
        self._post_set.insert(0, callback)

    def remove_pre_set_parameters_callback(self, callback):
        self._pre_set.remove(callback)

    def remove_post_set_parameters_callback(self, callback):
        self._post_set.remove(callback)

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

    def count_services(self, name):
        me = self._resolve(name)
        return sum(1 for s in _rt.cur.graph['services'] if s[0] == me)

    def count_publishers(self, topic):
        return next((t[2] for t in _rt.cur.graph['topics'] if t[0] == self._resolve(topic)), 0)

    def count_subscribers(self, topic):
        return next((t[3] for t in _rt.cur.graph['topics'] if t[0] == self._resolve(topic)), 0)

    def __enter__(self):
        return self

    def __exit__(self, *e):
        self.destroy_node()


_rt.lacks(Node, 'add_waitable count_clients destroy_guard_condition get_action_client_names_and_types_by_node get_action_names_and_types '
                'get_action_server_names_and_types_by_node get_client_names_and_types_by_node get_clients_info_by_service get_node_names_and_namespaces_with_enclaves '
                'get_publisher_names_and_types_by_node get_publishers_info_by_topic get_servers_info_by_service get_service_names_and_types_by_node get_subscriber_names_and_types_by_node '
                'get_subscriptions_info_by_topic guards handle remove_waitable set_descriptor wait_for_node waitables')
for _c, _n in ((Publisher, 'handle'), (Subscription, 'get_content_filter set_content_filter is_cft_enabled is_cft_supported handle'),
               (Client, 'configure_introspection handle'), (Service, 'configure_introspection handle')):
    _rt.lacks(_c, _n)


def _name_fault(name):
    """What the original has against the name of a topic or service, and where it begins."""
    if not name:
        return 'topic name must not be empty string', 0
    if name.endswith('/') and len(name) > 1:
        return 'topic name must not end with a forward slash', len(name) - 1
    bad = re.search(r'[^A-Za-z0-9_/~{}]', name)
    if bad:
        return "topic name must not contain characters other than alphanumerics, '_', '~', '{', or '}'", bad.start()
    if name[0].isdigit():
        return 'topic name token must not start with a number', 0
    bad = re.search(r'/[0-9]', name)
    if bad:
        return 'topic name token must not start with a number', bad.start() + 1
    if '~' in name[1:]:
        return "topic name must not have tilde '~' unless it is the first character", name.index('~', 1)
    if name[0] == '~' and len(name) > 1 and name[1] != '/':
        return "topic name must not have a tilde '~' that is not followed by a forward slash '/'", 1
    if '//' in name:
        return "topic name must not contain repeated '/'", name.index('//') + 1
    return None, 0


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
        p.__class__ = type('LifecyclePublisher', (p.__class__,), {
            'is_activated': property(lambda self: self.node._state == 'active')})
        return p


# In rclpy, both names mean the managed node.
Node = LifecycleNode


#=== rclpy/action/__init__.py
import collections
import sys
from enum import Enum

import n2r_msgs as _msgs
import n2r_rt as _rt

from rclpy.callback_groups import ReentrantCallbackGroup
from rclpy.node import Entity, _lines, _wait_graph
from rclpy.task import Future


class GoalResponse(Enum):
    REJECT = 1
    ACCEPT = 2


class CancelResponse(Enum):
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
            raise _rt.inner(TypeError(), 'act_news')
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

    def __init__(self, node, group, run, loc=None, part='goal'):
        super().__init__(node, group)
        self._q = collections.deque()
        self._runs = run
        self._loc = loc
        self._part = part
        self._ctx = collections.deque()

    def _role(self):
        return self._part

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

    def __init__(self, node, action_type, action_name, execute_callback=None, *, callback_group=None, goal_callback=None, handle_accepted_callback=None, cancel_callback=None, **kw):
        self._log = node.get_logger().get_child('action_server')
        if execute_callback is None and handle_accepted_callback is None:
            self._log.warning('Not handling nor executing the goal, this server will do nothing')
        node._type(action_type, 'action', 'act_type')
        super().__init__(node, callback_group)
        self._type = action_type
        self._handles = {}
        self._execute = execute_callback
        self._goal_cb = goal_callback or (lambda g: GoalResponse.ACCEPT)
        self._cancel_callback = cancel_callback or (lambda g: CancelResponse.REJECT)
        self._accepted_cb = handle_accepted_callback or (lambda g: g.execute())
        self._goals = _Part(node, callback_group, self._do_goal, _lines(self._goal_cb), 'goal')
        self._cancels = _Part(node, callback_group, self._do_cancel, _lines(self._cancel_callback), 'cancel')
        # rclpy starts the work as a task of the executor. It belongs to no group, so with several
        # threads everything else goes on, also a request to cancel.
        self._works = _Part(node, ReentrantCallbackGroup(), self._do_work, _lines(execute_callback), 'work')
        # A function for accepted goals may wait for something. Then it goes on as work of its own.
        self._accepts = _Part(node, ReentrantCallbackGroup(), lambda c: ((lambda: c), None), _lines(handle_accepted_callback), 'accepted')
        _rt.post('aserver', n=node._id, e=self._id, name=node._resolve(action_name), type=action_type._type)

    def register_execute_callback(self, fn):
        self._execute = fn

    def register_goal_callback(self, fn):
        self._goal_cb = fn or (lambda g: GoalResponse.ACCEPT)

    def register_handle_accepted_callback(self, fn):
        self._accepted_cb = fn or (lambda g: g.execute())

    def register_cancel_callback(self, fn):
        self._cancel_callback = fn or (lambda g: CancelResponse.REJECT)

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
            if not isinstance(r, GoalResponse):
                self._log.warning('Goal request callback did not return a GoalResponse type. Rejecting goal.')
            _rt.post('goal_res', gid=m['gid'], ok=ok)
            if ok:
                h = ServerGoalHandle(self, m['gid'], g)
                self._handles[m['gid']] = h
                c = self._accepted_cb(h)
                if hasattr(c, '__await__'):
                    self._accepts.push(c)
        return (lambda: self._goal_cb(g)), after

    def _do_cancel(self, m):
        h = self._handles.get(m['gid'])

        def after(r):
            ok = h is not None and r == CancelResponse.ACCEPT
            if ok:
                h.status = GoalStatus.STATUS_CANCELING
            _rt.post('cancel_res', gid=m['gid'], ok=ok)
        return (lambda: self._cancel_callback(h) if h else CancelResponse.REJECT), after

    def _run_goal(self, h, fn=None):
        fn = fn or self._execute
        if fn is None:
            raise _rt.inner(AttributeError("'ActionServer' object has no attribute '_execute_callback'", name='_execute_callback', obj=self),
                            'waitable', 'act_goal', 'act_accepted', 'await', 'act_accepted2', 'act_accepted3', 'act_no_work', cut='handler')
        self._works.push((h, fn))

    def _do_work(self, x):
        h, fn = x

        def after(r):
            r = r if r is not None else h._final
            if h.status in (1, 2, 3):
                self._log.warning(f'Goal state not set, assuming aborted. Goal ID: {_uuid(h.goal_id)}')
                h.status = GoalStatus.STATUS_ABORTED
            if not isinstance(r, self._type.Result):
                return self._break()
            self._handles.pop(h.goal_id, None)
            _rt.post('result', gid=h.goal_id, status=h.status, msg=_msgs.to_wire(r))

        def call():
            try:
                r = fn(h)
            except Exception as e:
                return self._failed(e)
            return (self._hold if _rt.is_blocking(r) else self._watch)(r) if hasattr(r, '__await__') else r
        return call, after

    @_rt.blocking
    async def _hold(self, r):
        try:
            return await r
        except Exception as e:
            return self._failed(e)

    async def _watch(self, r):
        try:
            return await r
        except Exception as e:
            return self._failed(e)

    def _break(self):
        """Something else than a result was returned. That shows only when the client asks for it."""
        async def later():
            await _rt.sleep_ms(4)
            ex = self.node.executor
            try:
                _msgs.foreign(self._type.Result)
            except _rt.Abort as e:
                ex._error = e
            ex._notify()
        _rt.Task(later(), _rt.cur)

    def _failed(self, e):
        """An error in the work does not end the node. The goal is over, and the node goes on."""
        self._log.error(f'Error raised in execute callback: {e}')
        sys.stderr.write(_rt.format_exc(e, lead=('act_work', 'await')))
        return self._type.Result()

    def destroy(self):
        for e in (self, self._goals, self._cancels, self._works, self._accepts):
            e._drop()


def _uuid(gid):
    """The number of a goal, as numpy prints it."""
    try:
        return '[' + ' '.join(f'{x:3d}' for x in bytes.fromhex(gid.replace('-', ''))) + ']'
    except ValueError:
        return gid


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
        if not self.accepted and not self._result.done():    # nobody knows this goal
            self._result.set_result(_ResultResponse(GoalStatus.STATUS_UNKNOWN, self._client._type.Result()))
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
        node._type(action_type, 'action', 'act_client_type')
        super().__init__(node, callback_group)
        self._type = action_type
        self._name = node._resolve(action_name)
        self._news = False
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
            raise _rt.inner(TypeError(), 'act_send')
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

    def _role(self):
        return 'news' if self._news else 'client'

    def _take(self):
        kind, m = self._q.popleft()
        self._news = kind == 'feedback'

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
#=== rclpy/utilities.py
"""Small helpers."""
import sys

from rclpy import ok, shutdown, try_shutdown  # noqa: F401
from rclpy.context import get_default_context  # noqa: F401


def remove_ros_args(args=None):
    """The arguments without everything between --ros-args and --."""
    r, inside = [], False
    for a in sys.argv if args is None else args:
        if a == '--ros-args':
            inside = True
        elif a == '--' and inside:
            inside = False
        elif not inside:
            r.append(a)
    return r


def get_rmw_implementation_identifier():
    import os
    return os.environ.get('RMW_IMPLEMENTATION') or 'rmw_fastrtps_cpp'


def get_available_rmw_implementations():
    return {'rmw_fastrtps_cpp'}


def timeout_sec_to_nsec(timeout_sec):
    return -1 if timeout_sec is None or timeout_sec < 0 else int(float(timeout_sec) * 1e9)
#=== rclpy/impl/__init__.py
#=== rclpy/impl/logging_severity.py
from rclpy.logging import LoggingSeverity  # noqa: F401
#=== rclpy/impl/rcutils_logger.py
from rclpy.logging import RcutilsLogger  # noqa: F401
#=== rclpy/guard_condition.py
from rclpy.node import GuardCondition  # noqa: F401
#=== rclpy/topic_or_service_is_hidden.py
HIDDEN_TOPIC_PREFIX = '_'
TOPIC_SEPARATOR_STRING = '/'


def topic_or_service_is_hidden(name):
    return any(t.startswith('_') for t in name.split('/') if t)
#=== rclpy/validate_topic_name.py
from rclpy.exceptions import InvalidServiceNameException, InvalidTopicNameException
from rclpy.node import _name_fault


def validate_topic_name(name, *, is_service=False):
    why, at = _name_fault(name)
    if why:
        raise (InvalidServiceNameException if is_service else InvalidTopicNameException)(name, why, at)
    return True
#=== rclpy/validate_full_topic_name.py
from rclpy.exceptions import InvalidServiceNameException, InvalidTopicNameException
from rclpy.node import _name_fault


def validate_full_topic_name(name, *, is_service=False):
    why, at = _name_fault(name)
    if not why and not name.startswith('/'):
        why, at = 'topic name must be absolute, it must lead with a \'/\'', 0
    if why:
        raise (InvalidServiceNameException if is_service else InvalidTopicNameException)(name, why, at)
    return True
#=== rclpy/validate_node_name.py
import re

from rclpy.exceptions import InvalidNodeNameException


def validate_node_name(node_name):
    bad = re.search(r'[^A-Za-z0-9_]', node_name)
    if not node_name:
        raise InvalidNodeNameException(node_name, 'node name must not be empty', 0)
    if bad:
        raise InvalidNodeNameException(node_name, "node name must not contain characters other than alphanumerics or '_'", bad.start())
    if node_name[0].isdigit():
        raise InvalidNodeNameException(node_name, 'node name must not start with a number', 0)
    return True
#=== rclpy/validate_namespace.py
import re

from rclpy.exceptions import InvalidNamespaceException


def validate_namespace(namespace):
    if not namespace.startswith('/'):
        raise InvalidNamespaceException(namespace, "namespace must be absolute, it must lead with a '/'", 0)
    if namespace != '/' and namespace.endswith('/'):
        raise InvalidNamespaceException(namespace, "namespace must not end with a '/', unless only a '/'", len(namespace) - 1)
    bad = re.search(r'[^A-Za-z0-9_/]', namespace)
    if bad:
        raise InvalidNamespaceException(namespace, "namespace must not contain characters other than alphanumerics, '_', or '/'", bad.start())
    if '//' in namespace:
        raise InvalidNamespaceException(namespace, "namespace must not contain repeated '/'", namespace.index('//') + 1)
    bad = re.search(r'/[0-9]', namespace)
    if bad:
        raise InvalidNamespaceException(namespace, 'namespace must not have a token that starts with a number', bad.start() + 1)
    return True
#=== rclpy/validate_parameter_name.py
from rclpy.exceptions import InvalidParameterException


def validate_parameter_name(name):
    if not name:
        raise InvalidParameterException(name)
    return True
#=== rclpy/expand_topic_name.py
def expand_topic_name(topic_name, node_name, node_namespace):
    ns = node_namespace if node_namespace.startswith('/') else f'/{node_namespace}'
    if topic_name.startswith('~'):
        topic_name = f"{ns.rstrip('/')}/{node_name}{topic_name[1:]}"
    topic_name = topic_name.replace('{node}', node_name).replace('{ns}', ns.strip('/')).replace('{namespace}', ns.strip('/'))
    return topic_name if topic_name.startswith('/') else f"{ns.rstrip('/')}/{topic_name}"
#=== rclpy/event_handler.py
"""What the middleware can report: who has been found, which settings clash, and what is late."""
from enum import IntEnum


class UnsupportedEventTypeError(RuntimeError):
    pass


class QoSPublisherEventType(IntEnum):
    RCL_PUBLISHER_OFFERED_DEADLINE_MISSED = 0
    RCL_PUBLISHER_LIVELINESS_LOST = 1
    RCL_PUBLISHER_OFFERED_INCOMPATIBLE_QOS = 2
    RCL_PUBLISHER_INCOMPATIBLE_TYPE = 3
    RCL_PUBLISHER_MATCHED = 4


class QoSSubscriptionEventType(IntEnum):
    RCL_SUBSCRIPTION_REQUESTED_DEADLINE_MISSED = 0
    RCL_SUBSCRIPTION_LIVELINESS_CHANGED = 1
    RCL_SUBSCRIPTION_REQUESTED_INCOMPATIBLE_QOS = 2
    RCL_SUBSCRIPTION_MESSAGE_LOST = 3
    RCL_SUBSCRIPTION_INCOMPATIBLE_TYPE = 4
    RCL_SUBSCRIPTION_MATCHED = 5


def _status(name, *fields):
    def __init__(self, **kw):
        for f in fields:
            setattr(self, f, kw.get(f, 0))

    def __repr__(self):
        return f"{name}({', '.join(f'{f}={getattr(self, f)}' for f in fields)})"
    return type(name, (), {'__init__': __init__, '__repr__': __repr__, '__slots__': fields})


_COUNT = ('total_count', 'total_count_change')
QoSRequestedDeadlineMissedInfo = _status('QoSRequestedDeadlineMissedInfo', *_COUNT)
QoSOfferedDeadlineMissedInfo = _status('QoSOfferedDeadlineMissedInfo', *_COUNT)
QoSLivelinessChangedInfo = _status('QoSLivelinessChangedInfo', 'alive_count', 'not_alive_count', 'alive_count_change', 'not_alive_count_change')
QoSLivelinessLostInfo = _status('QoSLivelinessLostInfo', *_COUNT)
QoSMessageLostInfo = _status('QoSMessageLostInfo', *_COUNT)
QoSRequestedIncompatibleQoSInfo = _status('QoSRequestedIncompatibleQoSInfo', *_COUNT, 'last_policy_kind')
QoSOfferedIncompatibleQoSInfo = QoSRequestedIncompatibleQoSInfo
IncompatibleTypeInfo = _status('IncompatibleTypeInfo', *_COUNT)
QoSSubscriptionMatchedInfo = _status('QoSSubscriptionMatchedInfo', *_COUNT, 'current_count', 'current_count_change')
QoSPublisherMatchedInfo = _status('QoSPublisherMatchedInfo', *_COUNT, 'current_count', 'current_count_change')


def _info(kind, d, pub):
    if kind == 'incompatible_qos':
        from rclpy.qos import QoSPolicyKind
        return QoSRequestedIncompatibleQoSInfo(**{**d, 'last_policy_kind': getattr(QoSPolicyKind, d['last_policy_kind'], 0)})
    return {'deadline': QoSOfferedDeadlineMissedInfo if pub else QoSRequestedDeadlineMissedInfo, 'liveliness': QoSLivelinessLostInfo if pub else QoSLivelinessChangedInfo,
            'message_lost': QoSMessageLostInfo, 'incompatible_type': IncompatibleTypeInfo, 'matched': QoSPublisherMatchedInfo if pub else QoSSubscriptionMatchedInfo}[kind](**d)


class SubscriptionEventCallbacks:
    def __init__(self, *, deadline=None, incompatible_qos=None, liveliness=None, message_lost=None, incompatible_type=None, matched=None, use_default_callbacks=True):
        self.deadline = deadline
        self.incompatible_qos = incompatible_qos
        self.liveliness = liveliness
        self.message_lost = message_lost
        self.incompatible_type = incompatible_type
        self.matched = matched
        self.use_default_callbacks = use_default_callbacks


class PublisherEventCallbacks:
    def __init__(self, *, deadline=None, liveliness=None, incompatible_qos=None, incompatible_type=None, matched=None, use_default_callbacks=True):
        self.deadline = deadline
        self.liveliness = liveliness
        self.incompatible_qos = incompatible_qos
        self.incompatible_type = incompatible_type
        self.matched = matched
        self.use_default_callbacks = use_default_callbacks
#=== rclpy/serialization.py
"""Messages as bytes: CDR, the format in which they travel and in which bags keep them."""
import array
import struct

import n2r_msgs as _msgs

_SIZE = {'bool': ('?', 1), 'byte': ('B', 1), 'char': ('B', 1), 'int8': ('b', 1), 'uint8': ('B', 1), 'int16': ('h', 2), 'uint16': ('H', 2), 'int32': ('i', 4), 'uint32': ('I', 4),
         'int64': ('q', 8), 'uint64': ('Q', 8), 'float32': ('f', 4), 'float64': ('d', 8)}


def serialize_message(message):
    out = bytearray()

    def align(n):
        out.extend(b'\0' * (-len(out) % n))

    def one(t, v):
        if t in _SIZE:
            c, n = _SIZE[t]
            align(n)
            out.extend(struct.pack('<' + c, v[0] if t == 'byte' else v))
        elif t in ('string', 'wstring'):
            b = v.encode() + b'\0' if t == 'string' else v.encode('utf-16-le')
            align(4)
            out.extend(struct.pack('<I', len(b) if t == 'string' else len(v)) + b)
        else:
            whole(v)

    def whole(m):
        for f in m._fields:
            v = getattr(m, f['name'])
            if f.get('arr'):
                if not f['arr']['fixed']:
                    align(4)
                    out.extend(struct.pack('<I', len(v)))
                for x in v:
                    one(f['type'], x)
            else:
                one(f['type'], v)
        if not m._fields:
            out.append(0)
    whole(message)
    return b'\0\1\0\0' + bytes(out)


def deserialize_message(serialized_message, message_type):
    data = bytes(serialized_message)
    order = '<' if data[1] & 1 else '>'
    at = 4

    def align(n):
        nonlocal at
        at += -(at - 4) % n

    def take(c, n):
        nonlocal at
        align(n)
        v = struct.unpack_from(order + c, data, at)[0]
        at += n
        return v

    def one(t):
        nonlocal at
        if t in _SIZE:
            v = take(*_SIZE[t])
            return bytes([v]) if t == 'byte' else v
        if t in ('string', 'wstring'):
            n = take('I', 4)
            n = n if t == 'string' else 2 * n
            b = data[at:at + n]
            at += n
            return b[:-1].decode() if t == 'string' else b.decode('utf-16-le')
        return whole(_msgs.get(t))

    def whole(cls):
        nonlocal at
        m = cls.__new__(cls)
        object.__setattr__(m, '_check_fields', False)
        for f in cls._fields:
            t = f['type']
            if f.get('arr'):
                n = f['arr']['n'] if f['arr']['fixed'] else take('I', 4)
                v = [one(t) for _ in range(n)]
                v = array.array(_msgs.CODE[t], v) if t in _msgs.CODE else v
            else:
                v = one(t)
            object.__setattr__(m, f['name'], v)
        if not cls._fields:
            at += 1
        return m
    return whole(message_type)
#=== rclpy/parameter_client.py
"""Reads and changes the parameters of another node, through its services."""
import n2r_rt as _rt

from rcl_interfaces.srv import DescribeParameters, GetParameters, GetParameterTypes, ListParameters, SetParameters, SetParametersAtomically
from rclpy.parameter import Parameter, parameter_dict_from_yaml_file


class AsyncParameterClient:
    def __init__(self, node, remote_node_name, qos_profile=None, callback_group=None):
        self.node = node
        self.remote_node_name = remote_node_name

        def client(kind, name):
            return node.create_client(kind, f'{remote_node_name}/{name}', callback_group=callback_group)
        self._get = client(GetParameters, 'get_parameters')
        self._list = client(ListParameters, 'list_parameters')
        self._set = client(SetParameters, 'set_parameters')
        self._types = client(GetParameterTypes, 'get_parameter_types')
        self._describe = client(DescribeParameters, 'describe_parameters')
        self._atomic = client(SetParametersAtomically, 'set_parameters_atomically')

    def _ask(self, client, callback, **fields):
        future = client.call_async(client.srv_type.Request(**fields))
        if callback:
            future.add_done_callback(callback)
        return future

    def services_are_ready(self):
        return all(c.service_is_ready() for c in (self._list, self._set, self._get, self._types, self._describe, self._atomic))

    @_rt.blocking
    async def wait_for_services(self, timeout_sec=None):
        left = float('inf') if timeout_sec is None else timeout_sec
        while not self.services_are_ready() and left > 0:
            await _rt.sleep_ms(250)
            left -= 0.25
        return self.services_are_ready()

    def list_parameters(self, prefixes=None, depth=None, callback=None):
        return self._ask(self._list, callback, prefixes=prefixes or [], depth=depth or 0)

    def get_parameters(self, names, callback=None):
        return self._ask(self._get, callback, names=names)

    def describe_parameters(self, names, callback=None):
        return self._ask(self._describe, callback, names=names)

    def get_parameter_types(self, names, callback=None):
        return self._ask(self._types, callback, names=names)

    def set_parameters(self, parameters, callback=None):
        return self._ask(self._set, callback, parameters=[p.to_parameter_msg() if isinstance(p, Parameter) else p for p in parameters])

    def set_parameters_atomically(self, parameters, callback=None):
        return self._ask(self._atomic, callback, parameters=[p.to_parameter_msg() if isinstance(p, Parameter) else p for p in parameters])

    def delete_parameters(self, names, callback=None):
        return self.set_parameters([Parameter(n) for n in names], callback)

    def load_parameter_file(self, parameter_file, use_wildcard=False, callback=None):
        return self.set_parameters(list(parameter_dict_from_yaml_file(parameter_file, use_wildcard, [self.remote_node_name]).values()), callback)

    def load_parameter_file_atomically(self, parameter_file, use_wildcard=False, callback=None):
        return self.set_parameters_atomically(list(parameter_dict_from_yaml_file(parameter_file, use_wildcard, [self.remote_node_name]).values()), callback)
#=== rclpy/parameter_event_handler.py
"""Tells a node when a parameter changes, its own or one of another node."""


class ParameterCallbackHandle:
    def __init__(self, parameter_name, node_name, callback):
        self.parameter_name = parameter_name
        self.node_name = node_name
        self.callback = callback


class ParameterEventCallbackHandle:
    def __init__(self, callback):
        self.callback = callback


class ParameterEventHandler:
    def __init__(self, node, qos_profile=None, qos_overriding_options=None):
        from rcl_interfaces.msg import ParameterEvent
        from rclpy.qos import qos_profile_parameter_events
        self.node = node
        self._one = []
        self._all = []
        self.parameter_event_subscription = node.create_subscription(ParameterEvent, '/parameter_events', self._event, qos_profile or qos_profile_parameter_events)

    def _event(self, event):
        # The newest callback comes first, as in the original.
        for h in list(self._one):
            p = self.get_parameter_from_event(event, h.parameter_name, h.node_name)
            if p:
                h.callback(p)
        for h in list(self._all):
            h.callback(event)

    def destroy(self):
        self.node.destroy_subscription(self.parameter_event_subscription)

    @staticmethod
    def get_parameters_from_event(event):
        yield from event.new_parameters
        yield from event.changed_parameters

    @staticmethod
    def get_parameter_from_event(event, parameter_name, node_name):
        if event.node == node_name:
            for p in ParameterEventHandler.get_parameters_from_event(event):
                if p.name == parameter_name:
                    return p
        return None

    def _path(self, node_name):
        if not node_name:
            return self.node.get_fully_qualified_name()
        return node_name if node_name.startswith('/') else f"{self.node.get_namespace().rstrip('/')}/{node_name}"

    def add_parameter_callback(self, parameter_name, node_name, callback):
        h = ParameterCallbackHandle(parameter_name, self._path(node_name), callback)
        self._one.insert(0, h)
        return h

    def remove_parameter_callback(self, handle):
        if handle not in self._one:
            raise RuntimeError("Callback doesn't exist")
        self._one.remove(handle)

    def add_parameter_event_callback(self, callback):
        h = ParameterEventCallbackHandle(callback)
        self._all.insert(0, h)
        return h

    def remove_parameter_event_callback(self, handle):
        if handle not in self._all:
            raise RuntimeError("Callback doesn't exist")
        self._all.remove(handle)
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

from geometry_msgs.msg import TransformStamped  # noqa: F401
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
#=== message_filters/__init__.py
"""Filters for messages: two sensors whose messages belong together arrive in one callback."""
import inspect
import itertools
from typing import Optional, Type, TypeVar, Union

from rclpy.callback_groups import CallbackGroup
from rclpy.clock import ROSClock
from rclpy.duration import Duration
from rclpy.event_handler import SubscriptionEventCallbacks
from rclpy.logging import LoggingSeverity, get_logger
from rclpy.node import Node
from rclpy.qos import QoSProfile
from rclpy.time import Time

MsgT = TypeVar('MsgT')
_NO_STAMP = ('can not use message filters messages without timestamp infomation when "allow_headerless" is disabled. '
             'auto assign ROSTIME to headerless messages once enabling constructor option of "allow_headerless".')


async def _each(waiting):
    for w in waiting:
        await w


class SimpleFilter:
    def __init__(self):
        self.callbacks = {}

    def registerCallback(self, cb, *args):
        conn = len(self.callbacks)
        self.callbacks[conn] = (cb, args)
        return conn

    def unregisterCallback(self, conn):
        del self.callbacks[conn]

    def signalMessage(self, *msg):
        done = [cb(*(msg + args)) for cb, args in list(self.callbacks.values())]
        waiting = [x for x in done if inspect.isawaitable(x)]
        return _each(waiting) if waiting else None


class Subscriber(SimpleFilter):
    def __init__(self, node: Node, msg_type: Type[MsgT], topic: str, qos_profile: Union[QoSProfile, int] = QoSProfile(depth=10), *,
                 callback_group: Optional[CallbackGroup] = None, event_callbacks: Optional[SubscriptionEventCallbacks] = None, qos_overriding_options=None, raw: bool = False,
                 content_filter_options=None) -> None:
        SimpleFilter.__init__(self)
        self.node = node
        self.topic = topic
        self.sub = self.node.create_subscription(msg_type, topic, self.callback, qos_profile, callback_group=callback_group, event_callbacks=event_callbacks, raw=raw)

    def callback(self, msg):
        return self.signalMessage(msg)

    def getTopic(self):
        return self.topic

    def __getattr__(self, key):
        if key == 'sub':
            raise AttributeError(key)
        return self.sub.__getattribute__(key)


def _stamp(msg, name, headerless, arrival=False):
    """When a message was made: from its header, or from the clock if that is allowed. None: it cannot be used."""
    if not hasattr(msg, 'header') or not hasattr(msg.header, 'stamp'):
        if not headerless:
            log = get_logger(name)
            log.set_level(LoggingSeverity.INFO)
            log.warning(_NO_STAMP)
            return None
        return ROSClock().now()
    return ROSClock().now() if arrival else Time.from_msg(msg.header.stamp)


class Cache(SimpleFilter):
    """Keeps the last messages, and finds them by time."""

    def __init__(self, f, cache_size=1, allow_headerless=False):
        SimpleFilter.__init__(self)
        self.connectInput(f)
        self.cache_size = cache_size
        self.cache_msgs = []
        self.cache_times = []
        self.allow_headerless = allow_headerless

    def connectInput(self, f):
        self.incoming_connection = f.registerCallback(self.add)

    def add(self, msg):
        stamp = _stamp(msg, 'message_filters_cache', self.allow_headerless)
        if stamp is None:
            return None
        while len(self.cache_msgs) >= self.cache_size:
            del self.cache_msgs[0]
            del self.cache_times[0]
        self.cache_msgs.append(msg)
        self.cache_times.append(stamp)
        return self.signalMessage(msg)

    def getInterval(self, from_stamp, to_stamp):
        return [m for m, t in zip(self.cache_msgs, self.cache_times) if t >= from_stamp and t <= to_stamp]

    def getElemAfterTime(self, stamp):
        return next((m for m, t in zip(self.cache_msgs, self.cache_times) if t >= stamp), None)

    def getElemBeforeTime(self, stamp):
        older = [m for m, t in zip(self.cache_msgs, self.cache_times) if t <= stamp]
        return older[-1] if older else None

    def getLatestTime(self):
        return self.cache_times[-1] if self.cache_times else None

    def getOldestTime(self):
        return self.cache_times[0] if self.cache_times else None

    def getLast(self):
        return None if self.getLatestTime() is None else self.getElemAfterTime(self.getLatestTime())


def _keep(queue, key, msg, most):
    queue[key] = msg
    while len(queue) > most:
        del queue[min(queue)]


class TimeSynchronizer(SimpleFilter):
    """Calls back with one message of every topic that have exactly the same stamp."""

    def __init__(self, fs, queue_size):
        SimpleFilter.__init__(self)
        self.connectInput(fs)
        self.queue_size = queue_size

    def connectInput(self, fs):
        self.queues = [{} for f in fs]
        self.input_connections = [f.registerCallback(self.add, q, i) for i, (f, q) in enumerate(zip(fs, self.queues))]

    def add(self, msg, my_queue, my_queue_index=None):
        _keep(my_queue, Time.from_msg(msg.header.stamp).nanoseconds, msg, self.queue_size)
        waiting = []
        for t in sorted(set.intersection(*(set(q) for q in self.queues))):
            waiting.append(self.signalMessage(*[q.pop(t) for q in self.queues]))
        waiting = [w for w in waiting if w is not None]
        return _each(waiting) if waiting else None


class ApproximateTimeSynchronizer(TimeSynchronizer):
    """Calls back with one message of every topic whose stamps are no more than slop seconds apart."""

    def __init__(self, fs, queue_size, slop, queue_offset=False, allow_headerless=False, sync_arrival_time=False):
        TimeSynchronizer.__init__(self, fs, queue_size)
        self.slop = Duration(seconds=slop)
        self.allow_headerless = allow_headerless
        self.sync_arrival_time = sync_arrival_time

    def add(self, msg, my_queue, my_queue_index=None):
        stamp = _stamp(msg, 'message_filters_approx', self.allow_headerless, self.sync_arrival_time)
        if stamp is None:
            return None
        now, slop = stamp.nanoseconds, self.slop.nanoseconds
        _keep(my_queue, now, msg, self.queue_size)
        near = []
        for i, q in enumerate(self.queues):
            times = [now] if i == my_queue_index else sorted((t for t in q if abs(t - now) <= slop), key=lambda t: abs(t - now))
            if not times:
                return None
            near.append(times)
        for times in itertools.product(*near):
            if max(times) - min(times) < slop and all(t in q for t, q in zip(times, self.queues)):
                return self.signalMessage(*[q.pop(t) for t, q in zip(times, self.queues)])
        return None


def __getattr__(name):
    if name in ('Chain', 'TimeSequencer', 'LatestTimeSynchronizer'):
        raise AttributeError(f'the real ROS 2 has message_filters.{name}, but this lab does not')
    raise AttributeError(f'module {__name__!r} has no attribute {name!r}')


#=== rosidl_runtime_py/__init__.py
"""Messages as text, and messages by their name."""
from .convert import get_message_slot_types, message_to_csv, message_to_ordereddict, message_to_yaml
from .set_message import set_message_fields
#=== rosidl_runtime_py/utilities.py
"""Finds the class of a message, a service or an action by its name."""
import importlib


def get_interface(identifier):
    parts = identifier.split('/')
    if len(parts) == 2:
        parts.insert(1, 'msg')
    return getattr(importlib.import_module('.'.join(parts[:-1])), parts[-1])


def is_message(interface):
    return getattr(interface, '_fields', None) is not None and not is_service(interface) and not is_action(interface)


def is_service(interface):
    return hasattr(interface, 'Request') and hasattr(interface, 'Response')


def is_action(interface):
    return hasattr(interface, 'Goal') and hasattr(interface, 'Result') and hasattr(interface, 'Feedback')


def _get(identifier, is_one, what):
    interface = get_interface(identifier)
    if not is_one(interface):
        raise ValueError(f"Expected '{identifier}' to be {what}")
    return interface


def get_message(identifier):
    return _get(identifier, is_message, 'a message')


def get_service(identifier):
    return _get(identifier, is_service, 'a service')


def get_action(identifier):
    return _get(identifier, is_action, 'an action')


#=== rosidl_runtime_py/convert.py
"""Messages as dictionaries, YAML and CSV."""
import array
from collections import OrderedDict

_PY = {'bool': 'boolean', 'byte': 'octet', 'char': 'uint8', 'float32': 'float', 'float64': 'double', 'string': 'string', 'wstring': 'wstring'}


def get_message_slot_types(msg):
    return OrderedDict((f['name'], f['type']) for f in msg._fields)


def _short(text, most):
    return text if most is None or len(text) <= most else text[:most] + '...'


def _plain(value, kind, truncate_length, no_arr, no_str):
    more = (truncate_length, no_arr, no_str)
    if isinstance(value, bytes):
        return _short(''.join(chr(c) for c in value), truncate_length)
    if isinstance(value, str):
        return f'<string length: <{len(value)}>>' if no_str else _short(value, truncate_length)
    if isinstance(value, (list, tuple, array.array)) or type(value).__name__ == 'ndarray':
        if no_arr:
            return f'<sequence type: {_PY.get(kind, kind)}, length: {len(value)}>'
        cut = truncate_length is not None and len(value) > truncate_length
        out = [_plain(v, kind, *more) for v in (value[:truncate_length] if cut else value)]
        return [*out, '...'] if cut else out
    if hasattr(value, '_fields'):
        return message_to_ordereddict(value, truncate_length=truncate_length, no_arr=no_arr, no_str=no_str)
    return value.item() if type(value).__module__ == 'numpy' else value


def message_to_ordereddict(msg, *, truncate_length=None, no_arr=False, no_str=False):
    return OrderedDict((f['name'], _plain(getattr(msg, f['name']), f['type'], truncate_length, no_arr, no_str)) for f in msg._fields)


def message_to_yaml(msg, *, truncate_length=None, no_arr=False, no_str=False, flow_style=False):
    import yaml

    class Dumper(yaml.Dumper):
        pass

    def fields(dumper, data):
        n = dumper.represent_mapping('tag:yaml.org,2002:map', data)
        n.flow_style = False    # the flow style is only for lists
        return n
    Dumper.add_representer(OrderedDict, fields)
    d = message_to_ordereddict(msg, truncate_length=truncate_length, no_arr=no_arr, no_str=no_str)
    return yaml.dump(d, Dumper=Dumper, allow_unicode=True, width=float('inf'), default_flow_style=flow_style, sort_keys=False)


def message_to_csv(msg, *, truncate_length=None, no_arr=False, no_str=False):
    def text(v):
        if isinstance(v, dict):
            return ','.join(text(x) for x in v.values())
        return ','.join(text(x) for x in v) if isinstance(v, list) else str(v)
    return text(message_to_ordereddict(msg, truncate_length=truncate_length, no_arr=no_arr, no_str=no_str))


#=== rosidl_runtime_py/set_message.py
"""Fills a message from a dictionary."""
import array


def set_message_fields(msg, values, expand_header_auto=False, expand_time_now=False):
    import n2r_msgs
    later = []
    try:
        items = values.items()
    except AttributeError:
        raise TypeError(f"Value '{values}' is expected to be a dictionary but is a {type(values).__name__}") from None
    for name, value in items:
        old = getattr(msg, name)
        field = next(f for f in msg._fields if f['name'] == name)
        kind = field['type']
        if field.get('arr'):
            if kind in n2r_msgs.CODE:
                value = array.array(n2r_msgs.CODE[kind], value)
            elif '/' in kind:
                rows = []
                for v in value:
                    one = n2r_msgs.get(kind)()
                    later += set_message_fields(one, v, expand_header_auto, expand_time_now) or []
                    rows.append(one)
                value = rows
            else:
                value = [type(old[0])(v) if len(old) else v for v in value]
        elif hasattr(old, '_fields'):
            if expand_header_auto and kind == 'std_msgs/msg/Header' and value == 'auto':
                later.append(lambda stamp, h=old: setattr(h, 'stamp', stamp))
                continue
            if expand_time_now and kind == 'builtin_interfaces/msg/Time' and value == 'now':
                later.append(lambda stamp, m=msg, n=name: setattr(m, n, stamp))
                continue
            later += set_message_fields(old, value, expand_header_auto, expand_time_now) or []
            continue
        elif isinstance(old, bytes):
            value = value if isinstance(value, bytes) else bytes([int(value)])
        elif not isinstance(value, type(old)):
            value = type(old)(value)
        setattr(msg, name, value)
    return later


#=== sensor_msgs_py/__init__.py
#=== sensor_msgs_py/numpy_compat.py
from numpy.lib.recfunctions import structured_to_unstructured, unstructured_to_structured
#=== sensor_msgs_py/point_cloud2.py
"""Point clouds as arrays of numpy, and back."""
import array
import sys
from collections import namedtuple

import numpy as np
from numpy.lib.recfunctions import structured_to_unstructured, unstructured_to_structured
from sensor_msgs.msg import PointCloud2, PointField

_DATATYPES = {PointField.INT8: np.dtype(np.int8), PointField.UINT8: np.dtype(np.uint8), PointField.INT16: np.dtype(np.int16), PointField.UINT16: np.dtype(np.uint16),
              PointField.INT32: np.dtype(np.int32), PointField.UINT32: np.dtype(np.uint32), PointField.FLOAT32: np.dtype(np.float32), PointField.FLOAT64: np.dtype(np.float64)}
DUMMY_FIELD_PREFIX = 'unnamed_field'


def dtype_from_fields(fields, point_step=None):
    names, offsets, kinds = [], [], []
    for i, f in enumerate(fields):
        kind = _DATATYPES[f.datatype]
        name = f'{DUMMY_FIELD_PREFIX}_{i}' if f.name == '' else f.name
        assert f.count > 0, "Can't process fields with count = 0."
        for a in range(f.count):
            names.append(f'{name}_{a}' if f.count > 1 else name)
            assert names[-1] not in names[:-1], 'Duplicate field names are not allowed!'
            offsets.append(f.offset + a * kind.itemsize)
            kinds.append(kind.str)
    form = {'names': names, 'formats': kinds, 'offsets': offsets}
    if point_step is not None:
        form['itemsize'] = point_step
    return np.dtype(form)


def read_points(cloud, field_names=None, skip_nans=False, uvs=None, reshape_organized_cloud=False):
    assert isinstance(cloud, PointCloud2), 'Cloud is not a sensor_msgs.msg.PointCloud2'
    points = np.ndarray(shape=(cloud.width * cloud.height,), dtype=dtype_from_fields(cloud.fields, point_step=cloud.point_step), buffer=bytearray(cloud.data))
    if field_names is not None:
        assert all(n in points.dtype.names for n in field_names), 'Requests field is not in the fields of the PointCloud!'
        points = points[list(field_names)]
    if bool(sys.byteorder != 'little') != bool(cloud.is_bigendian):
        points = points.byteswap(inplace=True)
    if skip_nans and not cloud.is_dense:
        fine = np.ones(len(points), dtype=bool)
        for n in points.dtype.names:
            fine = np.logical_and(fine, ~np.isnan(points[n]))
        points = points[fine]
    if uvs is not None:
        if not isinstance(uvs, np.ndarray):
            uvs = np.fromiter(uvs, int)
        points = points[uvs]
    if reshape_organized_cloud and cloud.height > 1:
        points = points.reshape(cloud.width, cloud.height)
    return points


def read_points_numpy(cloud, field_names=None, skip_nans=False, uvs=None, reshape_organized_cloud=False):
    assert all(cloud.fields[0].datatype == f.datatype for f in cloud.fields[1:] if field_names is None or f.name in field_names), 'All fields need to have the same datatype. Use `read_points()` otherwise.'
    return structured_to_unstructured(read_points(cloud, field_names=field_names, skip_nans=skip_nans, uvs=uvs, reshape_organized_cloud=reshape_organized_cloud))


def read_points_list(cloud, field_names=None, skip_nans=False, uvs=None):
    assert isinstance(cloud, PointCloud2), 'cloud is not a sensor_msgs.msg.PointCloud2'
    if field_names is None:
        field_names = [f.name for f in cloud.fields]
    Point = namedtuple('Point', field_names)
    return [Point._make(p) for p in read_points(cloud, field_names, skip_nans, uvs)]


def create_cloud(header, fields, points, step=None):
    kind = dtype_from_fields(fields, point_step=step)
    if isinstance(points, np.ndarray):
        if points.dtype.names is None:
            assert all(fields[0].datatype == f.datatype for f in fields[1:]), 'All fields need to have the same datatype. Pass a structured NumPy array with multiple dtypes otherwise.'
            points = unstructured_to_structured(points, dtype=kind)
        else:
            assert points.dtype == kind, 'PointFields and structured NumPy array dtype do not match for all fields! Check their field order, names and types.'
    else:
        points = np.array(list(map(tuple, points)), dtype=kind)
    assert len(points.shape) <= 2, 'Too many dimensions for organized cloud! Points can only be organized in max. two dimensional space'
    width = points.shape[0]
    cloud = PointCloud2(header=header, height=points.shape[1] if len(points.shape) == 2 else 1, width=width, is_dense=False, is_bigendian=sys.byteorder != 'little', fields=fields,
                        point_step=points.dtype.itemsize, row_step=points.dtype.itemsize * width)
    cloud.data = array.array('B', points.tobytes())
    return cloud


def create_cloud_xyz32(header, points):
    return create_cloud(header, [PointField(name=n, offset=4 * i, datatype=PointField.FLOAT32, count=1) for i, n in enumerate('xyz')], points)


def create_cloud_xyzrgb32(header, points):
    fields = [PointField(name=n, offset=4 * i, datatype=PointField.FLOAT32, count=1) for i, n in enumerate('xyz')]
    return create_cloud(header, [*fields, PointField(name='rgb', offset=12, datatype=PointField.UINT32, count=1)], points)


#=== rosbag2_py/__init__.py
"""Recordings: writes and reads the same bags as the command ros2 bag."""
import os
import warnings

import n2r_msgs as _msgs
import n2r_rt as _rt
from rclpy.clock_type import ClockType
from rclpy.duration import Duration
from rclpy.logging import get_logger
from rclpy.serialization import deserialize_message, serialize_message
from rclpy.time import Time


class _Record:
    """Settings with names, as the C++ side has them."""
    _kinds = ()    # (name, how a signature shows its type, the value without a word)

    def __init__(self, *args, **kw):
        names = [k[0] for k in self._kinds]
        given = dict(zip(names, args))
        need = [k[0] for k in self._kinds if len(k) == 2]
        if len(args) > len(names) or set(kw) - set(names) or set(kw) & set(given) or any(n not in given and n not in kw for n in need):
            sign = ', '.join(f'{k[0]}: {k[1]}' + (f' = {k[2]!r}' if len(k) > 2 else '') for k in self._kinds)
            said = ', '.join([*(repr(a) for a in args), *(['kwargs: ' + ', '.join(f'{k}={v!r}' for k, v in kw.items())] if kw else [])])
            raise TypeError(f'__init__(): incompatible constructor arguments. The following argument types are supported:\n    1. rosbag2_py._storage.{type(self).__name__}({sign})\n\nInvoked with: {said}')
        for k in self._kinds:
            v = given.get(k[0], kw.get(k[0], k[2] if len(k) > 2 else None))
            setattr(self, k[0], list(v) if isinstance(v, list) else v)

    def __eq__(self, other):
        return type(self) is type(other) and vars(self) == vars(other)

    __hash__ = None


class StorageOptions(_Record):
    _kinds = (('uri', 'str'), ('storage_id', 'str', ''), ('max_bagfile_size', 'typing.SupportsInt', 0), ('max_bagfile_duration', 'typing.SupportsInt', 0), ('max_cache_size', 'typing.SupportsInt', 104857600),
              ('storage_preset_profile', 'str', ''), ('storage_config_uri', 'str', ''), ('snapshot_mode', 'bool', False), ('start_time_ns', 'typing.SupportsInt', -1),
              ('end_time_ns', 'typing.SupportsInt', -1), ('custom_data', 'collections.abc.Mapping[str, str]', None))


class ConverterOptions(_Record):
    _kinds = (('input_serialization_format', 'str', ''), ('output_serialization_format', 'str', ''))


class TopicMetadata(_Record):
    _kinds = (('id', 'typing.SupportsInt'), ('name', 'str'), ('type', 'str'), ('serialization_format', 'str'), ('offered_qos_profiles', 'collections.abc.Sequence[rosbag2_py._storage.QoS]', []),
              ('type_description_hash', 'str', ''))


class StorageFilter(_Record):
    _kinds = (('topics', 'collections.abc.Sequence[str]', []), ('regex', 'str', ''), ('exclude_topics', 'collections.abc.Sequence[str]', []))


class TopicInformation(_Record):
    _kinds = (('topic_metadata', 'rosbag2_py._storage.TopicMetadata'), ('message_count', 'typing.SupportsInt', 0))


class BagMetadata(_Record):
    _kinds = (('version', 'typing.SupportsInt', 9), ('bag_size', 'typing.SupportsInt', 0), ('storage_identifier', 'str', ''), ('relative_file_paths', 'collections.abc.Sequence[str]', []),
              ('duration', 'object', None), ('starting_time', 'object', None), ('message_count', 'typing.SupportsInt', 0), ('topics_with_message_count', 'collections.abc.Sequence', []),
              ('compression_format', 'str', ''), ('compression_mode', 'str', ''), ('ros_distro', 'str', 'lyrical'))


def _place(uri):
    """The bag at this place. The programs of this process know all bags that lay on the disk when it began."""
    path = os.path.abspath(uri)
    bags = _rt.cur.bags
    b = bags.get(path) or next((b for d, b in bags.items() if f"{d}/{b['file']}" == path), None)
    return b and {**b, 'topics': sorted(b['topics'])}


class SequentialWriter:
    def __init__(self):
        self._uri = None
        self._topics = {}
        self._rows = []

    def open(self, storage_options, converter_options=None):
        path = os.path.abspath(storage_options.uri)
        if os.path.exists(path) or path in _rt.cur.bags:
            raise RuntimeError(f"Bag directory already exists ({storage_options.uri}), can't overwrite existing bag")
        self._uri = path
        os.makedirs(path)
        _rt.post('ask', id=0, what='rosbag', call='make', uri=path)
        _rt.cur.exit_hooks.append(self.close)    # a program that ends closes its bags

    def _open(self):
        if self._uri is None:
            raise RuntimeError('Bag is not open. Call open() before writing.')

    def create_topic(self, topic):
        self._open()
        self._topics.setdefault(topic.name, topic)

    def remove_topic(self, topic):
        self._topics.pop(topic.name, None)

    def write(self, topic_name, message, time_stamp, *more):
        self._open()
        if topic_name not in self._topics:
            raise RuntimeError(f"Failed to write on topic '{topic_name}'. Call create_topic() before first write.")
        kind = self._topics[topic_name].type
        self._rows.append([topic_name, str(int(time_stamp)), _msgs.to_wire(deserialize_message(message, _msgs.get(kind))), len(message)])

    def close(self):
        if self._uri is None:
            return
        kinds = [[t.name, t.type] for t in self._topics.values()]
        _rt.post('ask', id=0, what='rosbag', call='save', uri=self._uri, topics=kinds, rows=self._rows)
        # The same program may read it again.
        _rt.cur.bags[self._uri] = {'topics': [[*k, sum(r[0] == k[0] for r in self._rows)] for k in kinds], 'rows': [r[:3] for r in self._rows], 'bytes': 1100 + sum(r[3] + 31 for r in self._rows),
                                   'file': f'0_{os.path.basename(self._uri)}.mcap'}
        self._uri = None

    def take_snapshot(self):
        return False

    def split_bagfile(self):
        pass


class SequentialReader:
    def __init__(self):
        self._bag = None
        self._filter = None

    def open(self, storage_options, converter_options=None):
        self._bag = _place(storage_options.uri)
        if self._bag is None:
            log = get_logger('rosbag2_storage')
            kind = storage_options.storage_id
            if kind:
                log.error(f"Could not open '{storage_options.uri}' with '{kind}'. Error: No such file or directory")
                log.error(f"Could not load/open plugin with storage id: '{kind}'")
            log.info("Available storage plugins: 'sqlite3', 'mcap', ")
            raise RuntimeError(f'No storage could be initialized for the input URI: {storage_options.uri}')
        self._types = {n: t for n, t, _ in self._bag['topics']}
        self._rows = sorted(self._bag['rows'], key=lambda r: int(r[1]))
        self._at = 0

    def open_uri(self, uri):
        self.open(StorageOptions(uri=uri))

    def _find(self):
        if self._bag is None:
            raise RuntimeError('Bag is not open. Call open() before reading.')
        while self._at < len(self._rows) and not self._wanted(self._rows[self._at][0]):
            self._at += 1
        return self._at < len(self._rows)

    def _wanted(self, name):
        import re
        f = self._filter
        if f is None:
            return True
        near = {name, name.lstrip('/')}
        if near & set(f.exclude_topics):
            return False
        return not f.topics and not f.regex or bool(near & {x.lstrip('/') for x in f.topics}) or bool(f.regex and re.fullmatch(f.regex, name))

    def has_next(self):
        return self._find()

    def read_next_ext(self):
        """(topic, data, when it arrived, when it was sent), both in nanoseconds."""
        if not self._find():
            raise RuntimeError('Bag is at end. No next message.')
        name, t, wire = self._rows[self._at]
        self._at += 1
        return name, serialize_message(_msgs.from_wire(self._types[name], wire)), int(t), int(t)

    def read_next(self):
        warnings.warn('Use read_next_ext() which returns both send and receive timestamps instead of just receive timestamp.', DeprecationWarning, stacklevel=2)
        return self.read_next_ext()[:3]

    def seek(self, timestamp):
        self._find()
        self._at = next((i for i, r in enumerate(self._rows) if int(r[1]) >= int(timestamp)), len(self._rows))

    def set_filter(self, storage_filter):
        self._filter = storage_filter

    def reset_filter(self):
        self._filter = None

    def set_read_order(self, read_order):
        return True

    def get_all_topics_and_types(self):
        self._find()
        return [TopicMetadata(id=i, name=n, type=t, serialization_format='cdr') for i, (n, t, _) in enumerate(self._bag['topics'])]

    def get_metadata(self):
        self._find()
        return _facts(self._bag)

    def close(self):
        self._bag = None


SequentialCompressionReader, SequentialCompressionWriter = SequentialReader, SequentialWriter


def _facts(b):
    times = [int(r[1]) for r in b['rows']] or [0]
    return BagMetadata(version=9, bag_size=b['bytes'], storage_identifier='mcap', relative_file_paths=[b['file']], duration=Duration(nanoseconds=max(times) - min(times)),
                       starting_time=Time(nanoseconds=min(times), clock_type=ClockType.SYSTEM_TIME), message_count=len(b['rows']),
                       topics_with_message_count=[TopicInformation(topic_metadata=TopicMetadata(id=i, name=n, type=t, serialization_format='cdr'), message_count=c) for i, (n, t, c) in enumerate(b['topics'])])


class Info:
    def read_metadata(self, uri, storage_id=''):
        b = _place(uri)
        if b is None:
            raise RuntimeError(f'No storage could be initialized for the input URI: {uri}')
        return _facts(b)


def get_registered_readers():
    return {'mcap', 'sqlite3'}


def get_registered_writers():
    return {'mcap', 'sqlite3'}


def get_default_storage_id():
    return 'mcap'


def __getattr__(name):
    if name in ('Player', 'Recorder', 'RecordOptions', 'PlayOptions', 'Reindexer', 'bag_rewrite', 'MetadataIo'):
        raise AttributeError(f'the real ROS 2 has rosbag2_py.{name}, but this lab does not')
    raise AttributeError(f'module {__name__!r} has no attribute {name!r}')
#=== yaml/__init__.py
"""YAML, as the package PyYAML reads and writes it (YAML 1.1). Written for this lab after the behaviour
of PyYAML by Kirill Simonov and the YAML team, so that programs and launch files find what they need."""
import collections
import collections.abc
import datetime
import re

__version__ = '6.0.3'
__with_libyaml__ = False
_END = '\0\r\n\x85\u2028\u2029'
_GAP = _END + ' \t'


class Mark:
    def __init__(self, name, index, line, column, buffer):
        self.name, self.index, self.line, self.column, self.buffer = name, index, line, column, buffer

    def get_snippet(self, indent=4, max_length=75):
        if self.buffer is None:
            return None
        head = tail = ''
        a = b = self.index
        while a > 0 and self.buffer[a - 1] not in _END:
            a -= 1
            if self.index - a > max_length / 2 - 1:
                head = ' ... '
                a += 5
                break
        while b < len(self.buffer) and self.buffer[b] not in _END:
            b += 1
            if b - self.index > max_length / 2 - 1:
                tail = ' ... '
                b -= 5
                break
        return ' ' * indent + head + self.buffer[a:b] + tail + '\n' + ' ' * (indent + self.index - a + len(head)) + '^'

    def __str__(self):
        text = f'  in "{self.name}", line {self.line + 1}, column {self.column + 1}'
        s = self.get_snippet()
        return text if s is None else f'{text}:\n{s}'


class YAMLError(Exception):
    pass


class MarkedYAMLError(YAMLError):
    def __init__(self, context=None, context_mark=None, problem=None, problem_mark=None, note=None):
        self.context, self.context_mark, self.problem, self.problem_mark, self.note = context, context_mark, problem, problem_mark, note

    def __str__(self):
        a, b = self.context_mark, self.problem_mark
        same = a is not None and b is not None and self.problem is not None and (a.name, a.line, a.column) == (b.name, b.line, b.column)
        return '\n'.join(str(x) for x in (self.context, None if same else a, self.problem, b, self.note) if x is not None)


def _kind(name, module):
    c = type(name, (MarkedYAMLError,), {'__module__': module})
    return c


ScannerError = _kind('ScannerError', 'yaml.scanner')
ParserError = _kind('ParserError', 'yaml.parser')
ComposerError = _kind('ComposerError', 'yaml.composer')
ConstructorError = _kind('ConstructorError', 'yaml.constructor')
RepresenterError = type('RepresenterError', (YAMLError,), {'__module__': 'yaml.representer'})
ReaderError = type('ReaderError', (YAMLError,), {'__module__': 'yaml.reader'})

Token = collections.namedtuple('Token', 'id value start end plain')
Node = collections.namedtuple('Node', 'kind tag value start plain')
_Key = collections.namedtuple('_Key', 'number required index line column mark')


class _Scanner:
    """Cuts the text into tokens. In YAML the indentation counts, so blocks get a beginning and an end."""

    def __init__(self, text, name, shown):
        self.text = text.lstrip('\ufeff').replace('\r\n', '\n') + '\0'
        self.name, self.shown = name, shown
        self.i = self.line = self.col = 0
        self.indent, self.indents = -1, []
        self.flow = 0
        self.may_key = True
        self.keys = {}
        self.queue, self.taken = [], 0
        self.done = False

    # ---- the text ----
    def at(self, k=0):
        k += self.i
        return self.text[k] if k < len(self.text) else '\0'

    def go(self, n=1):
        for _ in range(n):
            c = self.text[self.i]
            self.i += 1
            if c in '\n\r\x85\u2028\u2029':
                self.line += 1
                self.col = 0
            else:
                self.col += 1

    def mark(self):
        return Mark(self.name, self.i, self.line, self.col, self.text if self.shown else None)

    # ---- the tokens ----
    def peek(self):
        while self._hungry():
            self._fetch()
        return self.queue[0] if self.queue else None

    def next(self):
        t = self.peek()
        self.queue.pop(0)
        self.taken += 1
        return t

    def _hungry(self):
        if self.done:
            return False
        if not self.queue:
            return True
        self._stale()
        return bool(self.keys) and min(k.number for k in self.keys.values()) == self.taken

    def _put(self, id_, value=None, start=None, end=None, plain=False, place=None):
        t = Token(id_, value, start, end or start, plain)
        self.queue.insert(len(self.queue) if place is None else place, t)

    def _stale(self):
        for level, k in list(self.keys.items()):
            if k.line != self.line or self.i - k.index > 1024:
                if k.required:
                    raise ScannerError('while scanning a simple key', k.mark, "could not find expected ':'", self.mark())
                del self.keys[level]

    def _drop_key(self):
        k = self.keys.pop(self.flow, None)
        if k and k.required:
            raise ScannerError('while scanning a simple key', k.mark, "could not find expected ':'", self.mark())

    def _save_key(self):
        if self.may_key:
            self._drop_key()
            self.keys[self.flow] = _Key(self.taken + len(self.queue), not self.flow and self.indent == self.col, self.i, self.line, self.col, self.mark())

    def _unwind(self, col):
        while not self.flow and self.indent > col:
            self.indent = self.indents.pop()
            self._put('<block end>', start=self.mark())

    def _deeper(self, col):
        if self.indent >= col:
            return False
        self.indents.append(self.indent)
        self.indent = col
        return True

    def _skip(self):
        while True:
            while self.at() == ' ':
                self.go()
            if self.at() == '#':
                while self.at() not in _END:
                    self.go()
            if self.at() == '\0' or self.at() not in _END:
                return
            self.go()
            if not self.flow:
                self.may_key = True

    def _fetch(self):
        self._skip()
        self._stale()
        self._unwind(self.col)
        c, after, here = self.at(), self.at(1), self.mark()
        three = self.text[self.i:self.i + 3]
        if c == '\0':
            self._unwind(-1)
            self._drop_key()
            self.may_key = False
            self.keys = {}
            self._put('<stream end>', start=here)
            self.done = True
        elif self.col == 0 and c == '%':
            self._unwind(-1)
            self._drop_key()
            self.may_key = False
            self.go()
            if not (self.at().isalnum() or self.at() in '-_'):
                raise ScannerError('while scanning a directive', here, f'expected alphabetic or numeric character, but found {self.at()!r}', self.mark())
            while self.at() not in _END:
                self.go()
            if self.at() != '\0':
                self.go()
        elif self.col == 0 and three in ('---', '...') and self.at(3) in _GAP:
            self._unwind(-1)
            self._drop_key()
            self.may_key = False
            self.go(3)
            self._put('<document start>' if c == '-' else '<document end>', start=here, end=self.mark())
        elif c in '[{':
            self._save_key()
            self.flow += 1
            self.may_key = True
            self._one(c, here)
        elif c in ']}':
            self._drop_key()
            self.flow = max(0, self.flow - 1)
            self.may_key = False
            self._one(c, here)
        elif c == ',':
            self.may_key = True
            self._drop_key()
            self._one(c, here)
        elif c == '-' and after in _GAP:
            if not self.flow:
                if not self.may_key:
                    raise ScannerError(None, None, 'sequence entries are not allowed here', here)
                if self._deeper(self.col):
                    self._put('<block sequence start>', start=here)
            self.may_key = True
            self._drop_key()
            self._one(c, here)
        elif c == '?' and (self.flow or after in _GAP):
            if not self.flow:
                if not self.may_key:
                    raise ScannerError(None, None, 'mapping keys are not allowed here', here)
                if self._deeper(self.col):
                    self._put('<block mapping start>', start=here)
            self.may_key = not self.flow
            self._drop_key()
            self._one(c, here)
        elif c == ':' and (self.flow or after in _GAP):
            k = self.keys.pop(self.flow, None)
            if k:
                place = k.number - self.taken
                self._put('?', start=k.mark, place=place)
                if not self.flow and self._deeper(k.column):
                    self._put('<block mapping start>', start=k.mark, place=place)
                self.may_key = False
            else:
                if not self.flow:
                    if not self.may_key:
                        raise ScannerError(None, None, 'mapping values are not allowed here', here)
                    if self._deeper(self.col):
                        self._put('<block mapping start>', start=here)
                self.may_key = not self.flow
                self._drop_key()
            self._one(c, here)
        elif c in '*&':
            self._save_key()
            self.may_key = False
            self.go()
            n = 0
            while self.at(n).isalnum() or self.at(n) in '-_':
                n += 1
            what = 'alias' if c == '*' else 'anchor'
            if not n or self.at(n) not in _GAP + '?:,]}%@`':
                self.go(n)
                raise ScannerError(f'while scanning an {what}', here, f'expected alphabetic or numeric character, but found {self.at()!r}', self.mark())
            name = self.text[self.i:self.i + n]
            self.go(n)
            self._put(f'<{what}>', name, here, self.mark())
        elif c == '!':
            self._save_key()
            self.may_key = False
            n = 1
            while self.at(n) not in _GAP and not (self.flow and self.at(n) in ',[]{}'):
                n += 1
            name = self.text[self.i:self.i + n]
            self.go(n)
            if name.startswith('!<'):
                name = name[2:-1]
            elif name.startswith('!!'):
                name = 'tag:yaml.org,2002:' + name[2:]
            self._put('<tag>', name, here, self.mark())
        elif c in '|>' and not self.flow:
            self.may_key = True
            self._drop_key()
            self._block(c, here)
        elif c in '\'"':
            self._save_key()
            self.may_key = False
            self._quoted(c, here)
        elif c not in _GAP + '-?:,[]{}#&*!|>\'"%@`' or after not in _GAP and (c == '-' or not self.flow and c in '?:'):
            self._save_key()
            self.may_key = False
            self._plain(here)
        else:
            raise ScannerError('while scanning for the next token', None, f'found character {c!r} that cannot start any token', here)

    def _one(self, c, here):
        self.go()
        self._put(c, start=here, end=self.mark())

    def _plain(self, here):
        out, gap = [], []
        indent, end = self.indent + 1, here
        while self.at() != '#':
            n = 0
            while True:
                c = self.at(n)
                if c in _GAP or c == ':' and self.at(n + 1) in _GAP + (',[]{}' if self.flow else '') or self.flow and c in ',?[]{}':
                    break
                n += 1
            if not n:
                break
            self.may_key = False
            out += gap + [self.text[self.i:self.i + n]]
            self.go(n)
            end = self.mark()
            gap = self._gap()
            if not gap or self.at() == '#' or not self.flow and self.col < indent:
                break
        self._put('<scalar>', ''.join(out), here, end, True)

    def _gap(self):
        """The space between two words of a plain text, which may go on in the next line."""
        n = 0
        while self.at(n) == ' ':
            n += 1
        self.go(n)
        if self.at() == '\0' or self.at() not in _END:
            return [' ' * n] if n else []
        self.go()
        self.may_key = True
        blank = 0
        while True:
            if self.col == 0 and self.text[self.i:self.i + 3] in ('---', '...') and self.at(3) in _GAP:
                return []
            if self.at() == ' ':
                self.go()
            elif self.at() != '\0' and self.at() in _END:
                blank += 1
                self.go()
            else:
                return ['\n' * blank or ' ']

    _ESCAPES = {'0': '\0', 'a': '\a', 'b': '\b', 't': '\t', '\t': '\t', 'n': '\n', 'v': '\v', 'f': '\f', 'r': '\r', 'e': '\x1b', ' ': ' ', '"': '"', '\\': '\\', '/': '/',
                'N': '\x85', '_': '\xa0', 'L': '\u2028', 'P': '\u2029'}

    def _quoted(self, q, here):
        out = []
        self.go()
        while True:
            c = self.at()
            if c == q == "'" and self.at(1) == "'":
                out.append("'")
                self.go(2)
            elif c == q:
                break
            elif q == '"' and c == '\\':
                self.go()
                e = self.at()
                size = {'x': 2, 'u': 4, 'U': 8}.get(e)
                if e in self._ESCAPES:
                    out.append(self._ESCAPES[e])
                    self.go()
                elif size:
                    self.go()
                    for k in range(size):
                        if self.at(k) not in '0123456789ABCDEFabcdef' or self.at(k) == '\0':
                            raise ScannerError('while scanning a double-quoted scalar', here, f'expected escape sequence of {size} hexadecimal numbers, but found {self.at(k)!r}', self.mark())
                    out.append(chr(int(self.text[self.i:self.i + size], 16)))
                    self.go(size)
                elif e != '\0' and e in _END:
                    self.go()
                    out.append('\n' * self._blank(here))
                else:
                    raise ScannerError('while scanning a double-quoted scalar', here, f'found unknown escape character {e!r}', self.mark())
            elif c in ' \t' or c in _END:
                n = 0
                while self.at(n) in ' \t':
                    n += 1
                space = self.text[self.i:self.i + n]
                self.go(n)
                if self.at() == '\0':
                    raise ScannerError('while scanning a quoted scalar', here, 'found unexpected end of stream', self.mark())
                if self.at() in _END:
                    self.go()
                    out.append('\n' * self._blank(here) or ' ')
                else:
                    out.append(space)
            else:
                out.append(c)
                self.go()
        self.go()
        self._put('<scalar>', ''.join(out), here, self.mark())

    def _blank(self, here):
        """Steps over empty lines inside of quotes, and counts them."""
        n = 0
        while True:
            if self.col == 0 and self.text[self.i:self.i + 3] in ('---', '...') and self.at(3) in _GAP:
                raise ScannerError('while scanning a quoted scalar', here, 'found unexpected document separator', self.mark())
            while self.at() in ' \t':
                self.go()
            if self.at() == '\0' or self.at() not in _END:
                return n
            n += 1
            self.go()

    def _block(self, style, here):
        self.go()
        keep, more = None, None
        for _ in range(2):
            c = self.at()
            if c in '+-':
                keep = c == '+'
                self.go()
            elif c in '123456789':
                more = int(c)
                self.go()
            elif c == '0':
                raise ScannerError('while scanning a block scalar', here, 'expected indentation indicator in the range 1-9, but found 0', self.mark())
        if self.at() not in _END + ' ':
            raise ScannerError('while scanning a block scalar', here, f'expected chomping or indentation indicators, but found {self.at()!r}', self.mark())
        while self.at() == ' ':
            self.go()
        if self.at() == '#':
            while self.at() not in _END:
                self.go()
        if self.at() not in _END:
            raise ScannerError('while scanning a block scalar', here, f'expected a comment or a line break, but found {self.at()!r}', self.mark())
        if self.at() != '\0':
            self.go()
        low = max(1, self.indent + 1)
        rows = []    # the empty lines before the next line
        if more:
            indent = low + more - 1
        else:
            widest = 0
            while self.at() != '\0' and self.at() in ' ' + _END:
                if self.at() == ' ':
                    self.go()
                    widest = max(widest, self.col)
                else:
                    rows.append('\n')
                    self.go()
            indent = max(low, widest)

        def step():
            while self.col < indent and self.at() == ' ':
                self.go()
        step()
        out, last = [], ''
        while True:
            while self.at() != '\0' and self.at() in _END:
                rows.append('\n')
                self.go()
                step()
            if self.col != indent or self.at() == '\0':
                break
            leads = self.at() not in ' \t'
            if out:
                # Folded: one line break between two ordinary lines is a space.
                if style == '>' and last == 'text' and leads:
                    out.append('' if rows else ' ')
                else:
                    out.append('\n')
            out += rows
            rows = []
            n = 0
            while self.at(n) not in _END:
                n += 1
            out.append(self.text[self.i:self.i + n])
            self.go(n)
            last = 'text' if leads else 'more'
            if self.at() == '\0':
                break
            self.go()
            step()
            if self.col < indent and self.at() not in _END:
                break
        body = ''.join(out)
        if out and keep is not False:
            body += '\n'
        if keep:
            body += ''.join(rows)
        self._put('<scalar>', body, here, self.mark())


class _Parser:
    """Puts the tokens together: nodes for scalars, sequences and mappings."""

    def __init__(self, scan):
        self.s = scan
        self.anchors = {}

    def documents(self):
        s = self.s
        first = True
        while True:
            while s.peek().id == '<document end>':
                s.next()
            if s.peek().id == '<stream end>':
                return
            start = s.peek().start
            if s.peek().id == '<document start>':
                start = s.next().start
            elif not first:
                raise ParserError(None, None, f"expected '<document start>', but found {s.peek().id!r}", s.peek().start)
            first = False
            self.anchors = {}
            if s.peek().id in ('<document start>', '<document end>', '<stream end>'):
                yield start, self.nothing(s.peek().start)
            else:
                yield start, self.node(True)

    @staticmethod
    def nothing(mark, tag=None):
        return Node('scalar', tag, '', mark, True)

    def node(self, block, loose=False):
        s = self.s
        t = s.peek()
        if t.id == '<alias>':
            s.next()
            if t.value not in self.anchors:
                raise ComposerError(None, None, f'found undefined alias {t.value!r}', t.start)
            return self.anchors[t.value]
        start, anchor, tag = t.start, None, None
        while s.peek().id in ('<anchor>', '<tag>'):
            t = s.next()
            if t.id == '<anchor>':
                anchor = t.value
            else:
                tag = t.value
        t = s.peek()
        if loose and t.id == '-':
            n = Node('sequence', tag, [], start, False)
        elif t.id == '<scalar>':
            n = Node('scalar', tag, t.value, start, t.plain)
        elif t.id == '[' or block and t.id == '<block sequence start>':
            n = Node('sequence', tag, [], start, False)
        elif t.id == '{' or block and t.id == '<block mapping start>':
            n = Node('mapping', tag, [], start, False)
        elif anchor is not None or tag is not None:
            n = self.nothing(start, tag)
        else:
            raise ParserError(f"while parsing a {'block' if block else 'flow'} node", start, f'expected the node content, but found {t.id!r}', t.start)
        if anchor is not None:
            self.anchors[anchor] = n
        if n.kind == 'scalar':
            if t.id == '<scalar>':
                s.next()
        elif t.id == '-':
            self._loose(n.value)
        else:
            {'[': self._flow_list, '{': self._flow_map, '<block sequence start>': self._block_list, '<block mapping start>': self._block_map}[t.id](n.value)
        return n

    def _loose(self, out):
        """A list that is not indented below its key."""
        s = self.s
        while s.peek().id == '-':
            t = s.next()
            out.append(self.nothing(t.end) if s.peek().id in ('-', '?', ':', '<block end>') else self.node(True))

    def _block_list(self, out):
        s = self.s
        start = s.next().start
        while s.peek().id == '-':
            t = s.next()
            out.append(self.nothing(t.end) if s.peek().id in ('-', '<block end>') else self.node(True))
        t = s.peek()
        if t.id != '<block end>':
            raise ParserError('while parsing a block collection', start, f'expected <block end>, but found {t.id!r}', t.start)
        s.next()

    def _block_map(self, out):
        s = self.s
        start = s.next().start
        stop = ('?', ':', '<block end>')
        while s.peek().id == '?':
            key = self.nothing(s.next().end)
            if s.peek().id not in stop:
                key = self.node(True, True)
            value = self.nothing(s.peek().start)
            if s.peek().id == ':':
                t = s.next()
                value = self.nothing(t.end) if s.peek().id in stop else self.node(True, True)
            out.append((key, value))
        t = s.peek()
        if t.id != '<block end>':
            raise ParserError('while parsing a block mapping', start, f'expected <block end>, but found {t.id!r}', t.start)
        s.next()

    def _flow_list(self, out):
        s = self.s
        start = s.next().start
        while s.peek().id != ']':
            if out:
                t = s.peek()
                if t.id != ',':
                    raise ParserError('while parsing a flow sequence', start, f"expected ',' or ']', but got {t.id!r}", t.start)
                s.next()
                if s.peek().id == ']':
                    break
            t = s.peek()
            if t.id == '?':
                out.append(Node('mapping', None, [self._pair(']')], t.start, False))
            else:
                out.append(self.node(False))
        s.next()

    def _flow_map(self, out):
        s = self.s
        start = s.next().start
        while s.peek().id != '}':
            if out:
                t = s.peek()
                if t.id != ',':
                    raise ParserError('while parsing a flow mapping', start, f"expected ',' or '}}', but got {t.id!r}", t.start)
                s.next()
                if s.peek().id == '}':
                    break
            if s.peek().id == '?':
                out.append(self._pair('}'))
            else:
                n = self.node(False)
                out.append((n, self.nothing(s.peek().start)))
        s.next()

    def _pair(self, end):
        s = self.s
        s.next()
        key = self.nothing(s.peek().start) if s.peek().id in (':', ',', end) else self.node(False)
        value = self.nothing(s.peek().start)
        if s.peek().id == ':':
            s.next()
            value = self.nothing(s.peek().start) if s.peek().id in (',', end) else self.node(False)
        return key, value


# ---- what a plain word means ----
_RULES = [(k, re.compile(r)) for k, r in (
    ('bool', r'(?:yes|Yes|YES|no|No|NO|true|True|TRUE|false|False|FALSE|on|On|ON|off|Off|OFF)\Z'),
    ('int', r'(?:[-+]?0b[0-1_]+|[-+]?0[0-7_]+|[-+]?(?:0|[1-9][0-9_]*)|[-+]?0x[0-9a-fA-F_]+|[-+]?[1-9][0-9_]*(?::[0-5]?[0-9])+)\Z'),
    ('float', r'(?:[-+]?(?:[0-9][0-9_]*)\.[0-9_]*(?:[eE][-+][0-9]+)?|\.[0-9][0-9_]*(?:[eE][-+][0-9]+)?|[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN))\Z'),
    ('merge', r'<<\Z'),
    ('null', r'(?:~|null|Null|NULL|)\Z'),
    ('timestamp', r'(?:\d{4}-\d\d-\d\d|\d{4}-\d\d?-\d\d?(?:[Tt]|[ \t]+)\d\d?:\d\d:\d\d(?:\.\d*)?(?:[ \t]*(?:Z|[-+]\d\d?(?::\d\d)?))?)\Z'),
    ('value', r'=\Z'))]
_T = 'tag:yaml.org,2002:'


def _means(text):
    return next((k for k, r in _RULES if r.match(text)), 'str')


def _sixty(text, kind):
    sign = -1 if text[:1] == '-' else 1
    v = 0
    for p in text.lstrip('+-').split(':'):
        v = v * 60 + kind(p)
    return sign * v


def _make(kind, text):
    if kind == 'null':
        return None
    if kind == 'bool':
        return text.lower() in ('yes', 'true', 'on')
    if kind == 'int':
        t = text.replace('_', '')
        body = t.lstrip('+-')
        sign = -1 if t[:1] == '-' else 1
        if ':' in t:
            return _sixty(t, int)
        if body == '0':
            return 0
        if body.startswith('0b'):
            return sign * int(body[2:], 2)
        if body.startswith('0x'):
            return sign * int(body[2:], 16)
        return sign * (int(body, 8) if body[0] == '0' else int(body))
    if kind == 'float':
        t = text.replace('_', '').lower()
        if t.lstrip('+-') == '.inf':
            return float('-inf') if t[0] == '-' else float('inf')
        return float('nan') if t == '.nan' else _sixty(t, float) if ':' in t else float(t)
    if kind == 'timestamp':
        m = re.match(r'(\d{4})-(\d\d?)-(\d\d?)(?:(?:[Tt]|[ \t]+)(\d\d?):(\d\d):(\d\d)(?:\.(\d*))?(?:[ \t]*(Z|([-+])(\d\d?)(?::(\d\d))?))?)?', text)
        y, mo, d, h, mi, s, part, zone, sign, zh, zm = m.groups()
        if h is None:
            return datetime.date(int(y), int(mo), int(d))
        tz = None
        if zone:
            away = datetime.timedelta(hours=int(zh or 0), minutes=int(zm or 0))
            tz = datetime.timezone.utc if zone == 'Z' else datetime.timezone(-away if sign == '-' else away)
        return datetime.datetime(int(y), int(mo), int(d), int(h), int(mi), int(s), int(((part or '')[:6]).ljust(6, '0')), tzinfo=tz)
    return text


class _Builder:
    """Makes Python values out of nodes."""

    def __init__(self, loader):
        self.loader = loader
        self.made = {}

    def build(self, n):
        if id(n) in self.made:
            return self.made[id(n)]
        for c in type(self.loader).__mro__:
            own = c.__dict__.get('_own', {}).get(n.tag)
            if own:
                return own(self.loader, n)
        tag = (n.tag or '').removeprefix(_T)
        if n.kind == 'scalar':
            if n.tag == '!' or not n.tag and not n.plain:
                return n.value
            kind = tag or _means(n.value)
            if kind in ('str', 'merge', 'value'):
                return n.value
            if kind in ('null', 'bool', 'int', 'float', 'timestamp'):
                return _make(kind, n.value)
        elif n.kind == 'sequence' and tag in ('', 'seq', 'python/tuple', 'python/list'):
            out = self.made[id(n)] = []
            out.extend(self.build(x) for x in n.value)
            return tuple(out) if tag == 'python/tuple' else out
        elif n.kind == 'mapping' and tag in ('', 'map', 'set', 'python/dict'):
            out = self.made[id(n)] = {}
            self._fill(out, n)
            return set(out) if tag == 'set' else out
        raise ConstructorError(None, None, f'could not determine a constructor for the tag {n.tag!r}', n.start)

    def pairs(self, n):
        """All pairs of a mapping. What comes with << stands before its own, so its own win."""
        merged, own = [], []
        for k, v in n.value:
            if k.kind == 'scalar' and k.plain and not k.tag and k.value == '<<':
                if v.kind == 'mapping':
                    merged += self.pairs(v)
                elif v.kind == 'sequence':
                    for x in reversed(v.value):
                        if x.kind != 'mapping':
                            raise ConstructorError('while constructing a mapping', n.start, f'expected a mapping for merging, but found {x.kind}', x.start)
                        merged += self.pairs(x)
                else:
                    raise ConstructorError('while constructing a mapping', n.start, f'expected a mapping or list of mappings for merging, but found {v.kind}', v.start)
            else:
                own.append((k, v))
        return merged + own

    def _fill(self, out, n):
        for k, v in self.pairs(n):
            key = tuple(self.build(k)) if k.kind == 'sequence' and False else self.build(k)
            if not isinstance(key, collections.abc.Hashable):
                raise ConstructorError('while constructing a mapping', n.start, 'found unhashable key', k.start)
            out[key] = self.build(v)


class BaseLoader:
    def __init__(self, stream):
        if isinstance(stream, bytes):
            text, name, shown = stream.decode('utf-8'), '<byte string>', True
        elif isinstance(stream, str):
            text, name, shown = stream, '<unicode string>', True
        else:
            text, name, shown = stream.read(), getattr(stream, 'name', '<file>'), False
            text = text.decode('utf-8') if isinstance(text, bytes) else text
        self._docs = _Parser(_Scanner(text, name, shown)).documents()
        self._builder = _Builder(self)

    @classmethod
    def add_constructor(cls, tag, constructor):
        if '_own' not in cls.__dict__:
            cls._own = {}
        cls._own[tag] = constructor

    def construct_object(self, node, deep=False):
        return self._builder.build(node)

    def construct_scalar(self, node):
        if node.kind != 'scalar':
            raise ConstructorError(None, None, f'expected a scalar node, but found {node.kind}', node.start)
        return node.value

    def construct_sequence(self, node, deep=False):
        return [self._builder.build(x) for x in node.value]

    def construct_mapping(self, node, deep=False):
        out = {}
        self._builder._fill(out, node)
        return out

    def get_data(self):
        return self._builder.build(next(self._docs)[1])

    def get_single_data(self):
        found = next(self._docs, None)
        if found is None:
            return None
        more = next(self._docs, None)
        if more is not None:
            raise ComposerError('expected a single document in the stream', found[0], 'but found another document', more[0])
        return self._builder.build(found[1])

    def dispose(self):
        pass


class SafeLoader(BaseLoader):
    pass


class FullLoader(SafeLoader):
    pass


class UnsafeLoader(FullLoader):
    pass


class Loader(UnsafeLoader):
    pass


CSafeLoader, CFullLoader, CLoader = SafeLoader, FullLoader, Loader


def load(stream, Loader):
    return Loader(stream).get_single_data()


def load_all(stream, Loader):
    loader = Loader(stream)
    for _, n in loader._docs:
        loader._builder.made = {}
        yield loader._builder.build(n)


def safe_load(stream):
    return load(stream, SafeLoader)


def safe_load_all(stream):
    return load_all(stream, SafeLoader)


def full_load(stream):
    return load(stream, FullLoader)


def full_load_all(stream):
    return load_all(stream, FullLoader)


def add_constructor(tag, constructor, Loader=None):
    for c in ([Loader] if Loader else [globals()['Loader'], FullLoader, UnsafeLoader]):
        c.add_constructor(tag, constructor)


# ---- writing ----
class ScalarNode:
    def __init__(self, tag, value, style=None):
        self.tag, self.value, self.style = tag, value, style


class SequenceNode:
    def __init__(self, tag, value, flow_style=None):
        self.tag, self.value, self.flow_style = tag, value, flow_style


class MappingNode(SequenceNode):
    pass


class BaseDumper:
    _safe = True

    def __init__(self, default_style=None, default_flow_style=False, sort_keys=True, **kw):
        self.default_style, self.default_flow_style, self.sort_keys = default_style, default_flow_style, sort_keys
        self.seen = {}
        self.keep = []

    @classmethod
    def add_representer(cls, kind, representer):
        if '_own' not in cls.__dict__:
            cls._own = {}
        cls._own[kind] = representer

    @classmethod
    def add_multi_representer(cls, kind, representer):
        if '_many' not in cls.__dict__:
            cls._many = []
        cls._many.append((kind, representer))

    def ignore_aliases(self, data):
        return data is None or data == () and isinstance(data, tuple) or isinstance(data, (str, bytes, bool, int, float))

    def represent_scalar(self, tag, value, style=None):
        return ScalarNode(tag, value, style if style is not None else self.default_style)

    def represent_str(self, data):
        return self.represent_scalar(_T + 'str', data)

    def represent_sequence(self, tag, sequence, flow_style=None):
        n = SequenceNode(tag, [], flow_style)
        self.seen[id(sequence)] = n
        n.value = [self.represent_data(x) for x in sequence]
        self._style(n, n.value, flow_style)
        return n

    def represent_mapping(self, tag, mapping, flow_style=None):
        n = MappingNode(tag, [], flow_style)
        self.seen[id(mapping)] = n
        items = list(mapping.items()) if hasattr(mapping, 'items') else list(mapping)
        if self.sort_keys:
            try:
                items.sort()
            except TypeError:
                pass
        n.value = [(self.represent_data(k), self.represent_data(v)) for k, v in items]
        self._style(n, [x for p in n.value for x in p], flow_style)
        return n

    def _style(self, n, parts, flow_style):
        if flow_style is None:
            best = all(isinstance(x, ScalarNode) and not x.style for x in parts)
            n.flow_style = self.default_flow_style if self.default_flow_style is not None else best

    def represent_data(self, data):
        if not self.ignore_aliases(data):
            if id(data) in self.seen:
                return self.seen[id(data)]
            self.keep.append(data)
        for c in type(self).__mro__:
            f = c.__dict__.get('_own', {}).get(type(data))
            if f:
                n = f(self, data)
                self.seen.setdefault(id(data), n)
                return n
        for c in type(self).__mro__:
            for kind, f in c.__dict__.get('_many', []):
                if isinstance(data, kind):
                    return f(self, data)
        return self._usual(data)

    def _usual(self, d):
        t = type(d)
        if d is None:
            return self.represent_scalar(_T + 'null', 'null')
        if t is str:
            return self.represent_str(d)
        if t is bool:
            return self.represent_scalar(_T + 'bool', 'true' if d else 'false')
        if t is int:
            return self.represent_scalar(_T + 'int', str(d))
        if t is float:
            s = '.nan' if d != d else '.inf' if d == float('inf') else '-.inf' if d == float('-inf') else repr(d).lower()
            return self.represent_scalar(_T + 'float', s.replace('e', '.0e', 1) if '.' not in s and 'e' in s else s)
        if t is list or t is tuple and self._safe:
            return self.represent_sequence(_T + 'seq', d)
        if t is tuple:
            return self.represent_sequence(_T + 'python/tuple', d)
        if t is dict:
            return self.represent_mapping(_T + 'map', d)
        if t is set:
            return self.represent_mapping(_T + 'set', dict.fromkeys(d))
        if t is bytes:
            import base64
            return self.represent_scalar(_T + 'binary', base64.encodebytes(d).decode('ascii'), '|')
        if t in (datetime.date, datetime.datetime):
            return self.represent_scalar(_T + 'timestamp', d.isoformat(' ') if t is datetime.datetime else d.isoformat())
        if self._safe:
            raise RepresenterError('cannot represent an object', d)
        if t is collections.OrderedDict:
            return self.represent_sequence(_T + 'python/object/apply:collections.OrderedDict', [[list(x) for x in d.items()]])
        name = f'{t.__module__}.{t.__qualname__}'
        if hasattr(d, '__dict__'):
            return self.represent_mapping(f'{_T}python/object:{name}', d.__dict__)
        raise RepresenterError('cannot represent an object', d)


class SafeDumper(BaseDumper):
    pass


class Dumper(SafeDumper):
    _safe = False


CSafeDumper, CDumper = SafeDumper, Dumper


class _Look:
    """In which ways can a text be written?"""

    def __init__(self, text, unicode):
        self.empty = not text
        self.lines = '\n' in text
        special = any(not (c == '\n' or ' ' <= c <= '~' or unicode and c != '\ufeff' and (c == '\x85' or '\xa0' <= c <= '\ud7ff' or '\ue000' <= c <= '\ufffd' or '\U00010000' <= c < '\U0010ffff')) for c in text)
        block = flow = text.startswith(('---', '...'))
        for i, c in enumerate(text):
            before = i == 0 or text[i - 1] in _GAP
            after = i + 1 >= len(text) or text[i + 1] in _GAP
            if i == 0 and c in '#,[]{}&*!|>\'"%@`' or i == 0 and c == '-' and after or i > 0 and c == '#' and before:
                block = flow = True
            if c in ('?:' if i == 0 else ',?[]{}:'):
                flow = True
                block = block or c in ('?:' if i == 0 else ':') and after
        edge = not self.empty and (text[0] in ' \n' or text[-1] in ' \n')
        plain = not (edge or special or self.lines or ' \n' in text or '\n ' in text)
        self.block_plain = plain and not block
        self.flow_plain = plain and not flow and not self.empty
        self.single = not (special or ' \n' in text or '\n ' in text)
        self.block = not (self.empty or special or ' \n' in text or text[-1] == ' ')


class _Writer:
    """Writes nodes as text, with the same choices of quotes and line breaks as the original."""

    def __init__(self, indent=None, width=None, allow_unicode=False, **kw):
        self.best = indent if indent and 1 < indent < 10 else 2
        self.width = width if width and width > self.best * 2 else 80
        self.unicode = allow_unicode
        self.out = []
        self.col = 0
        self.white = self.fresh = True    # after a space, and still in the indentation of a line
        self.indent = None
        self.flow = 0
        self.open = False
        self.names, self.said = {}, set()

    # ---- marks, spaces and lines ----
    def raw(self, text):
        self.out.append(text)
        self.col += len(text)

    def say(self, mark, need, white=False, fresh=False):
        self.raw(mark if self.white or not need else ' ' + mark)
        self.white = white
        self.fresh = self.fresh and fresh
        self.open = False

    def line(self):
        self.white = self.fresh = True
        self.col = 0
        self.out.append('\n')

    def down(self):
        indent = self.indent or 0
        if not self.fresh or self.col > indent or self.col == indent and not self.white:
            self.line()
        if self.col < indent:
            self.white = True
            self.raw(' ' * (indent - self.col))

    def deeper(self, flow=False, loose=False):
        """Goes one step to the right. Returns the way back."""
        old = self.indent
        if old is None:
            self.indent = self.best if flow else 0
        elif not loose:
            self.indent += self.best
        return old

    # ---- nodes ----
    def count(self, n, met):
        if id(n) in met:
            if self.names.get(id(n)) is None:
                self.names[id(n)] = f'id{len(self.names) + 1:03d}'
            return
        met.add(id(n))
        if not isinstance(n, ScalarNode):
            for x in n.value:
                for y in x if isinstance(x, tuple) else (x,):
                    self.count(y, met)

    def document(self, n, start, end):
        self.count(n, set())
        if start:
            self.down()
            self.say('---', True)
        self.node(n, root=True)
        self.down()
        if end:
            self.say('...', True)
            self.down()

    def node(self, n, root=False, mapping=False, key=False):
        if id(n) in self.names:
            if id(n) in self.said:
                self.say(f'*{self.names[id(n)]}', True)
                return
            self.said.add(id(n))
            self.say(f'&{self.names[id(n)]}', True)
        if isinstance(n, ScalarNode):
            old = self.deeper(flow=True)
            self.scalar(n, root, key)
            self.indent = old
            return
        many = isinstance(n, MappingNode)
        if n.tag != _T + ('map' if many else 'seq'):
            self.say(self.tag(n.tag), True)
        if self.flow or n.flow_style or not n.value:
            self.say('{' if many else '[', True, white=True)
            self.flow += 1
            old = self.deeper(flow=True)
            for i, x in enumerate(n.value):
                if i:
                    self.say(',', False)
                if self.col > self.width:
                    self.down()
                if not many:
                    self.node(x)
                elif self.short(x[0]):
                    self.node(x[0], mapping=True, key=True)
                    self.say(':', False)
                    self.node(x[1], mapping=True)
                else:
                    self.say('?', True)
                    self.node(x[0], mapping=True)
                    if self.col > self.width:
                        self.down()
                    self.say(':', True)
                    self.node(x[1], mapping=True)
            self.indent = old
            self.flow -= 1
            self.say('}' if many else ']', False)
            return
        old = self.deeper(loose=not many and mapping and not self.fresh)
        for x in n.value:
            self.down()
            if not many:
                self.say('-', True, fresh=True)
                self.node(x)
            elif self.short(x[0]):
                self.node(x[0], mapping=True, key=True)
                self.say(':', False)
                self.node(x[1], mapping=True)
            else:
                self.say('?', True, fresh=True)
                self.node(x[0], mapping=True)
                self.down()
                self.say(':', True, fresh=True)
                self.node(x[1], mapping=True)
        self.indent = old

    @staticmethod
    def tag(tag):
        return '!!' + tag[len(_T):] if tag.startswith(_T) else tag if tag.startswith('!') else f'!<{tag}>'

    def short(self, n):
        """Can this stand before a colon, or does it need a question mark?"""
        size = len(self.names[id(n)]) if id(n) in self.names else 0
        if id(n) in self.said:
            return size < 128
        size += len(self.tag(n.tag))
        if isinstance(n, ScalarNode):
            return size + len(n.value) < 128 and bool(n.value) and '\n' not in n.value
        return size < 128 and not n.value

    def scalar(self, n, root, key):
        text = n.value
        look = _Look(text, self.unicode)
        kind = n.tag.removeprefix(_T)
        plain = _means(text) == kind
        style = n.style
        if style == '"':
            pass
        elif not style and plain and not (key and (look.empty or look.lines)) and (look.flow_plain if self.flow else look.block_plain):
            style = ''
        elif style and style in '|>' and not self.flow and not key and look.block:
            pass
        elif (not style or style == "'") and look.single and not (key and look.lines):
            style = "'"
        else:
            style = '"'
        if not (plain if style == '' else kind == 'str'):
            self.say(self.tag(n.tag), True)
        split = not key
        if style == '':
            if text and not self.white:
                self.raw(' ')
            self.white = self.fresh = False
            self.words(text, split, False)
            self.open = root
        elif style == "'":
            self.say("'", True)
            self.words(text, split, True)
            self.say("'", False)
        elif style == '"':
            self.double(text, split)
        else:
            self.lines(text, style)

    def words(self, text, split, quoted):
        """Plain, or in single quotes: long lines go on in the next one, at a single space."""
        at = 0
        for part in re.findall(r' +|\n+|[^ \n]+', text):
            inside = at > 0 and at + len(part) < len(text)
            at += len(part)
            if part[0] == '\n':
                # One line break needs an empty line, because a single one would mean a space.
                for _ in part + '\n':
                    self.line()
                self.down()
            elif part == ' ' and self.col > self.width and split and (inside or not quoted):
                self.down()
                self.white = self.fresh = False
            else:
                self.raw(part.replace("'", "''") if quoted else part)

    def double(self, text, split):
        back = {v: k for k, v in _Scanner._ESCAPES.items() if k not in ' /\t'}
        self.say('"', True)
        start = 0
        for end in range(len(text) + 1):
            c = text[end] if end < len(text) else None
            if c is None or c in '"\\\x85\u2028\u2029\ufeff' or not (' ' <= c <= '~' or self.unicode and ('\xa0' <= c <= '\ud7ff' or '\ue000' <= c <= '\ufffd')):
                if start < end:
                    self.raw(text[start:end])
                    start = end
                if c is not None:
                    self.raw('\\' + back[c] if c in back else f'\\x{ord(c):02X}' if c <= '\xff' else f'\\u{ord(c):04X}' if c <= '\uffff' else f'\\U{ord(c):08X}')
                    start = end + 1
            if 0 < end < len(text) - 1 and (c == ' ' or start >= end) and self.col + end - start > self.width and split:
                self.raw(text[start:end] + '\\')
                start = max(start, end)
                self.down()
                self.white = self.fresh = False
                if text[start] == ' ':
                    self.raw('\\')
        self.say('"', False)

    def lines(self, text, style):
        """Literal and folded blocks."""
        hint = str(self.best) if text[0] in ' \n' else ''
        hint += '-' if text[-1] != '\n' else '+' if len(text) == 1 or text[-2] == '\n' else ''
        self.say(style + hint, True)
        self.line()
        at = 0
        led = True    # this line begins with a space
        for part in re.findall(r'\n+|[^\n]+', text):
            at += len(part)
            after = text[at:at + 1]
            if part[0] == '\n':
                if style == '>' and not led and after not in ('', ' '):
                    self.line()    # one line break needs an empty line, because a single one would mean a space
                for _ in part:
                    self.line()
                led = after == ' '
                continue
            if at == len(part):
                led = part[0] == ' '
            self.down()
            for w in re.findall(r' +|[^ ]+', part) if style == '>' else [part]:
                if w == ' ' and self.col > self.width:
                    self.down()
                else:
                    self.raw(w)
                self.white = self.fresh = False
        self.open = hint.endswith('+')


def dump_all(documents, stream=None, Dumper=Dumper, default_style=None, default_flow_style=False, canonical=None, indent=None, width=None, allow_unicode=None, line_break=None, encoding=None,
             explicit_start=None, explicit_end=None, version=None, tags=None, sort_keys=True):
    w = _Writer(indent=indent, width=width, allow_unicode=allow_unicode)
    for k, d in enumerate(documents):
        maker = Dumper(default_style=default_style, default_flow_style=default_flow_style, sort_keys=sort_keys)
        w.names, w.said = {}, set()
        w.document(maker.represent_data(d), explicit_start or k > 0, explicit_end)
    if w.open:
        w.say('...', True)
        w.down()
    text = ''.join(w.out)
    if stream is None:
        return text.encode(encoding) if encoding else text
    stream.write(text.encode(encoding) if encoding else text)
    return None


def dump(data, stream=None, Dumper=Dumper, **kwds):
    return dump_all([data], stream, Dumper=Dumper, **kwds)


def safe_dump_all(documents, stream=None, **kwds):
    return dump_all(documents, stream, Dumper=SafeDumper, **kwds)


def safe_dump(data, stream=None, **kwds):
    return dump_all([data], stream, Dumper=SafeDumper, **kwds)


def add_representer(data_type, representer, Dumper=Dumper):
    Dumper.add_representer(data_type, representer)


def add_multi_representer(data_type, multi_representer, Dumper=Dumper):
    Dumper.add_multi_representer(data_type, multi_representer)


#=== yaml/representer.py
from . import RepresenterError, SafeDumper as SafeRepresenter, Dumper as Representer
#=== yaml/loader.py
from . import FullLoader, Loader, SafeLoader, UnsafeLoader
#=== yaml/scanner.py
from . import ScannerError
#=== yaml/parser.py
from . import ParserError
#=== yaml/constructor.py
from . import ConstructorError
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
