// What the generator of interfaces says when a .msg, .srv or .action file, or the package around it,
// has a mistake. The texts are those of the real one (Lyrical, compared line by line).
import { lineOf, wrap } from './cmake.js';

const CMAKE = '/opt/ros/lyrical/share/rosidl_cmake/cmake/rosidl_generate_interfaces.cmake';
const PY = '/opt/ros/lyrical/lib/python3.14/site-packages/rosidl_adapter';
const indent = (t) =>
  t
    .split('\n')
    .map((l) => (l ? `  ${l}` : ''))
    .join('\n');
/** Where in CMakeLists.txt the generator was called. */
const caller = (p, x) =>
  `  CMakeLists.txt:${lineOf(p.fs.read(`${x.path}/CMakeLists.txt`), 'rosidl_generate_interfaces')} (rosidl_generate_interfaces)`;

/** A mistake that CMake finds: `line` is the place in the generator, for those who look it up. */
export const generating = (p, x, line, text) =>
  `CMake Error at ${CMAKE}:${line} (message):\n${indent(text)}\nCall Stack (most recent call first):\n${caller(p, x)}\n\n`;

const FRAMES = `Traceback (most recent call last):

  File "<frozen runpy>", line 198, in _run_module_as_main
  File "<frozen runpy>", line 88, in _run_code
  File "${PY}/__main__.py", line 19, in <module>
    main()
    ~~~~^^
  File "${PY}/main.py", line 54, in main
    abs_idl_file = convert_to_idl(
        pathlib.Path(basepath), args.package_name,
        pathlib.Path(relative_path), output_dir)
  File "${PY}/__init__.py", line 22, in convert_to_idl
    return convert_msg_to_idl(
        package_dir, package_name, interface_file, output_dir / 'msg')
  File "${PY}/msg/__init__.py", line 32, in convert_msg_to_idl
    msg = parse_message_string(package_name, input_file.stem, content)
`;
const BAD_NAME = `  File "${PY}/parser.py", line 585, in parse_message_string
    msg = MessageSpecification(pkg_name, msg_name, fields, constants)
  File "${PY}/parser.py", line 413, in __init__
    self.base_type = BaseType(
                     ~~~~~~~~^
        pkg_name + PACKAGE_NAME_MESSAGE_TYPE_SEPARATOR + msg_name)
        ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "${PY}/parser.py", line 228, in __init__
    raise InvalidResourceName(
        "'{}' is an invalid message name. It should have the pattern '{}'".format(
            self.type, VALID_MESSAGE_NAME_PATTERN.pattern))
`;
/** A mistake in the file itself, found by the small Python program that reads it. */
function adapting(p, x, trace, last) {
  const build = `${p.cwd}/build/${x.name}`;
  const head = wrap(
    `execute_process(/usr/bin/python3 -m rosidl_adapter --package-name ${x.name} --arguments-file ${build}/rosidl_adapter__arguments__${x.name}.json --output-dir ${build}/rosidl_adapter/${x.name} --output-file ${build}/rosidl_adapter/${x.name}.idls) returned error code 1:`,
  );
  return `CMake Error at /opt/ros/lyrical/share/rosidl_adapter/cmake/rosidl_adapt_interfaces.cmake:57 (message):\n${indent(`${head}\n\n${trace}\n${wrap(last)}`)}\n\nCall Stack (most recent call first):\n  ${CMAKE}:132 (rosidl_adapt_interfaces)\n${caller(p, x)}\n\n`;
}
export const badMessageName = (p, x, name) =>
  adapting(
    p,
    x,
    FRAMES + BAD_NAME,
    `rosidl_adapter.parser.InvalidResourceName: '${name}' is an invalid message name. It should have the pattern '^[A-Z][A-Za-z0-9]*$'`,
  );
export const noSuchFile = (p, x, n) =>
  generating(
    p,
    x,
    95,
    wrap(
      `rosidl_generate_interfaces() the passed file '${n}' doesn't exist relative to the CMAKE_CURRENT_SOURCE_DIR '${x.path}'`,
    ),
  );
export const notInGroup = (p, x) =>
  generating(
    p,
    x,
    223,
    wrap(
      "Packages installing interfaces must include '<member_of_group>rosidl_interface_packages</member_of_group>' in their package.xml",
    ),
  );
