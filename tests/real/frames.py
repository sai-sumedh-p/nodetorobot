"""Writes the lines of the original rclpy that stand in a traceback, as site/js/py/shim.py needs them.

python tests/real/frames.py SOURCES SHIM   Renews the table FRAMES in the file SHIM. SOURCES is a folder that
contains rclpy/ in the version of the container (Lyrical: 10.0.11, from github.com/ros2/rclpy). It has to be
run with the Python of that version of ROS (3.14), because every Python marks the places in its own way.
"""
import ast
import linecache
import os
import re
import sys
import traceback

LIB = '/opt/ros/lyrical/lib/python3.14/site-packages/'
N, X, T, A = 'node', 'executors', 'task', 'action/server'
# name: file, function (Class.function if there are several), text in the line, what is marked
TABLE = {
    # rclpy.spin and its relatives
    'spin': ('__init__', 'spin', 'executor.spin_once()', 'spin_once'),
    'spin_node_once': ('__init__', 'spin_once', 'executor.spin_once(', 'spin_once'),
    'spin_future': ('__init__', 'spin_until_future_complete', 'executor.spin_until_future_complete(', 'spin_until_future_complete'),
    'x_spin': (X, 'Executor.spin', 'self._spin_once_impl()', '_spin_once_impl'),
    'x_future': (X, 'Executor.spin_until_future_complete', '(future, timeout_sec)', '_spin_once_until_future_complete'),
    'x_future_left': (X, 'Executor.spin_until_future_complete', '(future, timeout_left)', '_spin_once_until_future_complete'),
    'init': ('__init__', 'init', 'return InitContextManager(', 'InitContextManager'),
    'init2': ('__init__', 'InitContextManager.__init__', 'self.context.init(', 'init'),
    'init3': ('context', 'Context.init', "raise RuntimeError('Context.init()", 'raise'),
    'shutdown': ('__init__', 'shutdown', '_shutdown(context=context)', '_shutdown'),
    'shutdown2': ('utilities', 'shutdown', 'context.shutdown()', 'shutdown'),
    'shutdown3': ('context', 'Context.shutdown', 'raise RuntimeError(', 'raise'),
    'no_executor': ('__init__', 'spin_once', 'get_global_executor() if', 'get_global_executor'),
    'no_executor2': ('__init__', 'get_global_executor', 'SingleThreadedExecutor()', 'SingleThreadedExecutor'),
    'no_executor3': (X, 'SingleThreadedExecutor.__init__', 'super().__init__(', '__init__'),
    'no_executor4': (X, 'Executor.__init__', 'self._guard', 'GuardCondition'),
    'no_executor5': ('guard_condition', 'GuardCondition.__init__', 'raise RuntimeError(', 'raise'),
    # one round of an executor: with one thread, and with several
    'run': (X, 'SingleThreadedExecutor._spin_once_impl', 'handler()', 'handler'),
    'run2': (T, 'Task.__call__', 'self._execute_coroutine_step(', '_execute_coroutine_step'),
    'once': (X, 'SingleThreadedExecutor.spin_once', '_spin_once_impl(', '_spin_once_impl'),
    'once_future': (X, 'SingleThreadedExecutor._spin_once_until_future_complete', '_spin_once_impl(', '_spin_once_impl'),
    'raise': (X, 'SingleThreadedExecutor._spin_once_impl', 'raise exception', 'raise'),
    'wait': (X, 'SingleThreadedExecutor._spin_once_impl', 'wait_for_ready_callbacks(', 'wait_for_ready_callbacks'),
    'once_m': (X, 'MultiThreadedExecutor.spin_once', '_spin_once_impl(', '_spin_once_impl'),
    'once_future_m': (X, 'MultiThreadedExecutor._spin_once_until_future_complete', '_spin_once_impl(', '_spin_once_impl'),
    'raise_m': (X, 'MultiThreadedExecutor._spin_once_impl', 'future.result()', 'result'),
    'raise_m2': (T, 'Future.result', 'raise ', 'raise'),
    'wait_m': (X, 'MultiThreadedExecutor._spin_once_impl', 'wait_for_ready_callbacks(', 'wait_for_ready_callbacks'),
    'wait2': (X, 'wait_for_ready_callbacks', 'return next(self._cb_iter)', 'next'),
    'wait3': (X, '_wait_for_ready_callbacks', 'wait_set.wait(', 'wait'),
    'subs': (X, '_wait_for_ready_callbacks', 'node.subscriptions', 'filter'),
    'ended': (X, '_wait_for_ready_callbacks', 'raise ExternalShutdownException', 'raise'),
    'guard': (X, '_take_guard_condition._execute', 'await await_or_execute(', 'await'),
    # one callback
    'step': (T, '_execute_coroutine_step', 'coro.send(None)', 'send'),
    'task': (T, 'Task.__call__', 'self._handler(*', '_handler'),
    'handler': (X, 'handler', 'await call_coroutine()', 'await'),
    'take': (X, 'handler', 'take_from_wait_list(entity)', 'take_from_wait_list'),
    'await': (X, 'await_or_execute', 'return callback(*args)', 'callback'),
    'timer': (X, '_take_timer._execute', 'await await_or_execute(tmr.callback)', 'await'),
    'sub': (X, '_take_subscription._execute', 'await await_or_execute(', 'await'),
    'service': (X, '_take_service._execute', 'await await_or_execute(', 'await'),
    'waitable': (X, '_take_waitable._execute', 'waitable.execute(', 'await'),
    'timer_kind': (X, '_take_timer', 'arg_name = check_argument_type(', 'check_argument_type'),
    'timer_kind2': (X, '_take_timer.check_argument_type', 'inspect.signature(', 'signature'),
    'timer_none': (X, '_take_timer', 'if arg_name is not None', ':arg_name'),
    'send': (X, '_take_service._execute', 'srv.send_response(', 'send_response'),
    'send2': ('service', 'send_response', 'self._send_response(', '_send_response'),
    'send3': ('service', '_send_response', 'raise TypeError', 'raise'),
    # nodes
    'node': (N, 'Node.__init__', 'super().__init__(', '__init__'),
    'no_init': (N, 'BaseNode.__init__', "raise NotInitializedException(", 'raise'),
    'c_node': (N, 'BaseNode.__init__', '_rclpy.Node(', 'Node'),
    'node_name': (N, 'BaseNode.__init__', 'validate_node_name(', 'validate_node_name'),
    'node_name2': ('validate_node_name', 'validate_node_name', 'raise InvalidNodeName', 'raise'),
    'namespace': (N, 'BaseNode.__init__', 'validate_namespace(', 'validate_namespace'),
    'group': (N, 'default_callback_group', 'return ', '.default_callback_group'),
    'handle': (N, 'BaseNode.handle', 'return self.__node', '.__node'),
    'logger': (N, 'get_logger', 'return ', '._logger'),
    'create_node': ('__init__', 'create_node', 'return Node(', 'Node'),
    # publishers
    'pub': (N, 'Node.create_publisher', '_create_publisher_handle(', '_create_publisher_handle'),
    'pub_group': (N, 'Node.create_publisher', 'self.default_callback_group', '.default_callback_group'),
    'pub_qos': (N, 'Node.create_publisher', '_validate_qos_or_depth_parameter(', '_validate_qos_or_depth_parameter'),
    'pub_resolve': (N, '_create_publisher_handle', 'resolve_topic_name(', 'resolve_topic_name'),
    'pub_from': (N, '_create_publisher_handle', 'raise ex', 'raise'),
    'pub_name': (N, '_create_publisher_handle', '_validate_topic_or_service_name(', '_validate_topic_or_service_name'),
    'pub_type': (N, '_create_publisher_handle', 'check_is_valid_msg_type(', 'check_is_valid_msg_type'),
    'publish': ('publisher', 'publish', 'self.__publisher.publish(msg)', 'publish'),
    'publish_type': ('publisher', 'publish', "raise TypeError('Expected", 'raise'),
    # subscriptions
    'sub_qos': (N, 'Node.create_subscription', '_validate_qos_or_depth_parameter(', '_validate_qos_or_depth_parameter'),
    'sub_group': (N, 'Node.create_subscription', 'self.default_callback_group', '.default_callback_group'),
    'sub_handle': (N, 'Node.create_subscription', '_create_subscription_handle(', '_create_subscription_handle'),
    'sub_resolve': (N, '_create_subscription_handle', 'resolve_topic_name(', 'resolve_topic_name'),
    'sub_from': (N, '_create_subscription_handle', 'raise ex', 'raise'),
    'sub_name': (N, '_create_subscription_handle', '_validate_topic_or_service_name(', '_validate_topic_or_service_name'),
    'sub_type': (N, '_create_subscription_handle', 'check_is_valid_msg_type(', 'check_is_valid_msg_type'),
    'sub_make': (N, 'Node.create_subscription', 'Subscription(', 'Subscription'),
    'sub_make2': ('subscription', 'Subscription.__init__', 'super().__init__(', '__init__'),
    'sub_make3': ('subscription', 'BaseSubscription.__init__', 'self.callback = callback', '=callback'),
    'sub_make4': ('subscription', 'callback', 'self._set_callback_type(', '_set_callback_type'),
    'sub_make5': ('subscription', '_set_callback_type', 'raise RuntimeError(', 'raise'),
    # services and clients
    'srv': (N, 'Node.create_service', '_create_service_handle(', '_create_service_handle'),
    'srv_handle': (N, '_create_service_handle', 'with self.handle:', '.handle'),
    'srv_type': (N, '_create_service_handle', 'check_is_valid_srv_type(', 'check_is_valid_srv_type'),
    'srv_name': (N, '_create_service_handle', '_validate_topic_or_service_name(', '_validate_topic_or_service_name'),
    'client': (N, 'Node.create_client', '_create_client_handle(', '_create_client_handle'),
    'client_group': (N, 'Node.create_client', 'self.default_callback_group', '.default_callback_group'),
    'client_type': (N, '_create_client_handle', 'check_is_valid_srv_type(', 'check_is_valid_srv_type'),
    'client_name': (N, '_create_client_handle', '_validate_topic_or_service_name(', '_validate_topic_or_service_name'),
    'call_type': ('client', 'call_async', 'raise TypeError', 'raise'),
    'call_wait': ('client', 'Client.call', 'event.wait(', 'wait'),
    'wait_service': ('client', 'wait_for_service', 'time.sleep(', 'sleep'),
    'wait_server': ('action/client', 'wait_for_server', 'time.sleep(', 'sleep'),
    # names, types, quality of service
    'qos': (N, '_validate_qos_or_depth_parameter', 'raise TypeError(', 'raise'),
    'resolve': (N, 'resolve_topic_name', 'rclpy_resolve_name(', 'rclpy_resolve_name'),
    'topic': (N, '_validate_topic_or_service_name', 'validate_topic_name(', 'validate_topic_name'),
    'topic2': ('validate_topic_name', 'validate_topic_name', 'raise InvalidTopicName', 'raise'),
    'service2': ('validate_topic_name', 'validate_topic_name', 'raise InvalidServiceName', 'raise'),
    'msg_type': ('type_support', 'check_is_valid_msg_type', 'check_for_type_support(', 'check_for_type_support'),
    'full': (N, '_validate_topic_or_service_name', 'validate_full_topic_name(', 'validate_full_topic_name'),
    'full2': ('validate_full_topic_name', 'validate_full_topic_name', 'raise InvalidTopicName', 'raise'),
    'full3': ('validate_full_topic_name', 'validate_full_topic_name', 'raise InvalidServiceName', 'raise'),
    'msg_other': ('type_support', 'check_is_valid_msg_type', 'raise RuntimeError(', 'raise'),
    'srv_other': ('type_support', 'check_is_valid_srv_type', 'raise RuntimeError(', 'raise'),
    'srv_type2': ('type_support', 'check_is_valid_srv_type', 'check_for_type_support(', 'check_for_type_support'),
    'support': ('type_support', 'check_for_type_support', '_TYPE_SUPPORT', '._TYPE_SUPPORT'),
    # timers
    'timer_group': (N, 'create_timer', 'self.default_callback_group', '.default_callback_group'),
    'timer_period': (N, 'create_timer', 'float(timer_period_sec)', 'float'),
    # parameters
    'param': (N, 'declare_parameter', 'self.declare_parameters(', 'declare_parameters'),
    'param_over': (N, 'declare_parameters', 'self._parameter_overrides:', '._parameter_overrides'),
    'param_only': (N, 'declare_parameters', 'raise TypeError(\n                    f"when declaring', 'raise'),
    'param_infer': (N, 'declare_parameters', 'Parameter.Type.from_parameter_value(value)', 'from_parameter_value'),
    'param_infer2': ('parameter', 'from_parameter_value', "raise TypeError(\n                        'The given value is not a list", 'raise'),
    'param_infer3': ('parameter', 'from_parameter_value', 'raise TypeError(\n                    f"The given value', 'raise'),
    'param_none': (N, 'declare_parameters', "raise ValueError(\n                            'Cannot declare a statically typed", 'raise'),
    'param_unset': (N, 'get_parameter', 'raise ParameterUninitializedException(', 'raise'),
    'param_twice': (N, 'declare_parameters', 'raise ParameterAlreadyDeclaredException(', 'raise'),
    'param_common': (N, 'declare_parameters', '_declare_parameter_common(', '_declare_parameter_common'),
    'param_kind': (N, '_declare_parameter_common', 'raise InvalidParameterTypeException(', 'raise'),
    'param_value': (N, '_declare_parameter_common', 'raise InvalidParameterValueException(', 'raise'),
    'param_get': (N, 'get_parameter', 'raise ParameterNotDeclaredException(', 'raise'),
    'param_set': (N, 'set_parameters', '_set_parameters_atomically(', '_set_parameters_atomically'),
    'param_set2': (N, '_set_parameters_atomically', '_check_undeclared_parameters(', '_check_undeclared_parameters'),
    'param_set3': (N, '_check_undeclared_parameters', 'raise ParameterNotDeclaredException(', 'raise'),
    'param_own': (N, 'get_parameter', 'self.has_parameter(name)', 'has_parameter'),
    'param_own2': (N, 'has_parameter', 'self._parameters', '._parameters'),
    # the logger
    **{f'log_{k}': ('impl/rcutils_logger', k, 'return self.log(', 'log') for k in ('debug', 'info', 'warning', 'error', 'fatal')},
    'log': ('impl/rcutils_logger', 'log', '_rclpy.rclpy_logging_rcutils_log(', 'rclpy_logging_rcutils_log'),
    # actions
    'act_type': (A, 'ActionServer.__init__', 'check_for_type_support(', 'check_for_type_support'),
    'act_client_type': ('action/client', 'ActionClient.__init__', 'check_for_type_support(', 'check_for_type_support'),
    'act_goal': (A, 'execute', '_execute_goal_request(', 'await'),
    'act_goal2': (A, '_execute_goal_request', 'await_or_execute(self._goal_callback', 'await'),
    'act_accepted': (A, '_execute_goal_request', 'await_or_execute(self._handle_accepted_callback', 'await'),
    'act_accepted2': (A, 'default_handle_accepted_callback', 'goal_handle.execute()', 'execute'),
    'act_accepted3': (A, 'ServerGoalHandle.execute', 'notify_execute(', 'notify_execute'),
    'act_no_work': (A, 'notify_execute', 'self._execute_callback is None', '._execute_callback'),
    'act_cancel': (A, 'execute', '_execute_cancel_request(', 'await'),
    'act_cancel2': (A, '_execute_cancel_request', 'await_or_execute(self._cancel_callback', 'await'),
    'act_work': (A, '_execute_goal', 'await_or_execute(execute_callback', 'await'),
    'act_news': (A, 'publish_feedback', 'raise TypeError', 'raise'),
    'act_send': ('action/client', 'send_goal_async', 'raise TypeError', 'raise'),
    'act_feedback': ('action/client', 'ActionClient.execute', 'feedback_callback', 'await'),
}


def functions(tree):
    """Every function with its full name: Class.function, or function.inner."""
    def walk(node, names):
        for n in ast.iter_child_nodes(node):
            if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                if not isinstance(n, ast.ClassDef):
                    yield '.'.join([*names, n.name]), n
                yield from walk(n, [*names, n.name])
            else:
                yield from walk(n, names)
    return list(walk(tree, []))


def frame(src, file, func, text, mark):
    path = f'{LIB}rclpy/{file}.py'
    code = open(os.path.join(src, 'rclpy', f'{file}.py'), encoding='utf-8').read()
    lines = code.splitlines(keepends=True)
    linecache.cache[path] = (len(code), 0, lines, path)
    first, *rest = text.split('\n')
    for name, node in functions(ast.parse(code)):
        if name != func and not name.endswith('.' + func):
            continue
        if any(isinstance(d, ast.Name) and d.id == 'overload' for d in node.decorator_list):
            continue
        hits = []
        for n in ast.walk(node):
            if not hasattr(n, 'lineno'):
                continue
            seg = ast.get_source_segment(code, n) or ''
            line = lines[n.lineno - 1]
            if first not in line and not (rest and text in code[code.find(seg):][:len(text) + 200]):
                continue
            if rest and rest[0].strip() not in ''.join(lines[n.lineno - 1:n.lineno + len(rest)]):
                continue
            if mark == 'raise':
                ok = isinstance(n, ast.Raise)
            elif mark == 'await':
                ok = isinstance(n, ast.Await)
            elif mark[0] == '.':
                ok = isinstance(n, ast.Attribute) and n.attr.endswith(mark[1:])
            elif mark[0] == ':':
                ok = isinstance(n, ast.Name) and n.id == mark[1:]
            elif mark[0] == '=':
                ok = isinstance(n, ast.Attribute) and n.attr == mark[1:] and isinstance(n.ctx, ast.Store)
            else:
                f = n.func if isinstance(n, ast.Call) else None
                ok = f is not None and mark in (getattr(f, 'id', None), getattr(f, 'attr', None))
            if ok:
                hits.append(n)
        if hits:
            n = min(hits, key=lambda x: (x.lineno, x.col_offset))
            f = traceback.FrameSummary(path, n.lineno, node.name, lookup_line=False, end_lineno=n.end_lineno, colno=n.col_offset, end_colno=n.end_col_offset)
            return ''.join(traceback.StackSummary.from_list([f]).format()).replace(LIB, '$L')
    return None


def main():
    src, shim = sys.argv[1:3]
    out = []
    for name, place in TABLE.items():
        t = frame(src, *place)
        if t is None:
            print('not found:', name, place)
            continue
        out.append(f'@{name}\n{t}')
    text = open(shim, encoding='utf-8').read()
    new = re.sub(r"(?s)(\nFRAMES = r'''\n).*?(\n''')", lambda m: m[1] + ''.join(out).rstrip('\n') + m[2], text)
    if new == text:
        print('nothing changed: does the table FRAMES exist?')
    with open(shim, 'w', encoding='utf-8', newline='\n') as f:
        f.write(new)
    print(len(out), 'places')


main()
