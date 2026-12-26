// What the generator of interfaces says when a .msg, .srv or .action file, or the package around it,
// has a mistake. The texts are those of the real one (Lyrical, compared line by line), and the checks
// come in the same order as in rosidl_adapter/parser.py.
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
export const noSuchFile = (p, x, n) =>
  generating(
    p,
    x,
    95,
    wrap(
      `rosidl_generate_interfaces() the passed file '${n}' doesn't exist relative to the CMAKE_CURRENT_SOURCE_DIR '${x.path}'`,
    ),
  );
export const afterPackage = (p, x) =>
  generating(p, x, 64, wrap('rosidl_generate_interfaces() must be called before ament_package()'));
export const notFoundBefore = (p, x, dep) =>
  generating(
    p,
    x,
    192,
    wrap(
      `rosidl_generate_interfaces() the passed dependency '${dep}' has not been found before using find_package()`,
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

/** A type of another package that cannot be found: only the build notices it, with a traceback. */
export function noSuchType(p, x, first, type, named) {
  const [pkg, dir, name] = type.split('/');
  const gen = 'rosidl_generator_type_description';
  const lib = `/opt/ros/lyrical/lib/python3.14/site-packages/${gen}/__init__.py`;
  const from = pkg === x.name ? `${p.cwd}/build/${x.name}/${gen}/${x.name}` : `/opt/ros/lyrical/share/${pkg}`;
  const why = named
    ? `  File "${lib}", line 162, in generate_type_hash
    with include_path.open('r') as include_file:
         ~~~~~~~~~~~~~~~~~^^^^^
  File "/usr/lib/python3.14/pathlib/__init__.py", line 772, in open
    return io.open(self, mode, buffering, encoding, errors, newline)
           ~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
FileNotFoundError: [Errno 2] No such file or directory: '${from}/${dir}/${name}.json'`
    : `  File "${lib}", line 160, in generate_type_hash
    pkg_dir = include_map[pkg]
              ~~~~~~~~~~~^^^^^
KeyError: '${pkg}'`;
  const target = `CMakeFiles/${x.name}__${gen}.dir`;
  return `Traceback (most recent call last):
  File "/opt/ros/lyrical/lib/${gen}/${gen}", line 50, in <module>
    sys.exit(main())
             ~~~~^^
  File "/opt/ros/lyrical/lib/${gen}/${gen}", line 46, in main
    generate_type_hash(args.generator_arguments_file)
    ~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
${why}
gmake[2]: *** [${target}/build.make:75: ${gen}/${x.name}/${first.replace(/\.\w+$/, '.json')}] Error 1
gmake[1]: *** [CMakeFiles/Makefile2:286: ${target}/all] Error 2
gmake[1]: *** Waiting for unfinished jobs....
gmake: *** [Makefile:146: all] Error 2`;
}

// ---- mistakes inside a .msg, .srv or .action file ----
const code = (...l) => l.map((x) => `    ${x}\n`).join('');
const file = (name, line, where, ...l) => `  File "${PY}/${name}", line ${line}, in ${where}\n${code(...l)}`;
const at = (line, where, ...l) => file('parser.py', line, where, ...l);
const HEAD = `  File "<frozen runpy>", line 198, in _run_module_as_main
  File "<frozen runpy>", line 88, in _run_code
${file('__main__.py', 19, '<module>', 'main()', '~~~~^^')}${file(
  'main.py',
  54,
  'main',
  'abs_idl_file = convert_to_idl(',
  '    pathlib.Path(basepath), args.package_name,',
  '    pathlib.Path(relative_path), output_dir)',
)}`;
/** The way from the program to the text of one kind of file. */
const reader = (kind, line, call, inner) =>
  HEAD +
  file(
    '__init__.py',
    line,
    'convert_to_idl',
    `return convert_${kind}_to_idl(`,
    `    package_dir, package_name, interface_file, output_dir / '${kind}')`,
  ) +
  file(
    `${kind}/__init__.py`,
    inner,
    `convert_${kind}_to_idl`,
    `${call}(package_name, input_file.stem, content)`,
  );
const MSG = reader('msg', 22, 'msg = parse_message_string', 32);
const SRV = reader('srv', 27, 'srv = parse_service_string', 31);
const ACTION = reader('action', 32, 'action = parse_action_string', 31);
const part = (line, kind, what) =>
  at(
    line,
    `parse_${kind === 'srv' ? 'service' : 'action'}_string`,
    `${what}_message = parse_message_string(`,
    `    pkg_name, ${kind}_name + ${kind === 'srv' ? 'SERVICE_' : 'ACTION_'}${what.toUpperCase()}${kind === 'srv' ? '_MESSAGE' : ''}_SUFFIX, ${what}${kind === 'srv' ? '_message' : ''}_string)`,
  );

const inString = 'parse_message_string';
const FIELD = at(
  557,
  inString,
  'fields.append(Field(',
  '              ~~~~~^',
  '    Type(type_string, context_package_name=pkg_name),',
  `    ${'^'.repeat(49)}`,
  '    field_name, optional_default_value_string))',
  `    ${'^'.repeat(42)}`,
);
const TYPE = at(558, inString, 'Type(type_string, context_package_name=pkg_name),', `~~~~${'^'.repeat(44)}`);
const BASE =
  TYPE +
  at(
    300,
    '__init__',
    'super(Type, self).__init__(',
    '~~~~~~~~~~~~~~~~~~~~~~~~~~^',
    '    type_string,',
    '    ^^^^^^^^^^^^',
    '    context_package_name=context_package_name)',
    `    ${'^'.repeat(42)}`,
  );
const CONSTANT = at(
  573,
  inString,
  'constants.append(Constant(type_string, name, value))',
  `                 ~~~~~~~~${'^'.repeat(26)}`,
);
const SPEC = at(585, inString, 'msg = MessageSpecification(pkg_name, msg_name, fields, constants)');
const DEFAULT =
  FIELD +
  at(
    385,
    '__init__',
    'self.default_value = parse_value_string(',
    '                     ~~~~~~~~~~~~~~~~~~^',
    '    type_, default_value_string)',
    `    ${'^'.repeat(28)}`,
  );
const VALUE = at(636, 'parse_value_string', 'return parse_primitive_value_string(type_, value_string)');
const CONSTANT_VALUE =
  CONSTANT +
  at(
    350,
    '__init__',
    'self.value = parse_primitive_value_string(',
    `             ${'~'.repeat(28)}^`,
    '    Type(primitive_type), value_string)',
    `    ${'^'.repeat(35)}`,
  );
const SHORT = '...<2 lines>...';

const PRIMITIVE = /^(bool|byte|char|float32|float64|u?int(8|16|32|64)|string|wstring|duration|time)$/;
const NAME = '^(?!.*__)(?!.*_$)[a-z][a-z0-9_]*$';
const BIG = '^[A-Z][A-Za-z0-9]*$';
const LOUD = '^[A-Z]([A-Z0-9_]?[A-Z0-9]+)*$';
const fits = (pattern, s) => new RegExp(pattern).test(s);

const BEGIN = 'Traceback (most recent call last):\n';
/** Python also shows the errors that led to the last one. */
const during = (way, last) =>
  `${BEGIN}${way}${last}\n\nDuring handling of the above exception, another exception occurred:\n\n`;
const noInt = (v, base = 10) => `ValueError: invalid literal for int() with base ${base}: '${v}'`;
/** A mistake as Python shows it: the way to it, its kind and the last line. */
class Wrong extends Error {
  constructor(way, kind, text, first = '') {
    super(text);
    this.way = way;
    this.kind = kind;
    this.first = first;
    this.before = '';
  }
}
const OWN = 'rosidl_adapter.parser.';
const badName = (way, line, error, what, by, value, pattern) =>
  new Wrong(
    way +
      at(
        line,
        '__init__',
        `raise ${error.replace(OWN, '')}(`,
        `    "'{}' is an invalid ${what} name. It should have the pattern '{}'".format(`,
        `        ${by}.pattern))`,
      ),
    error,
    `'${value}' is an invalid ${what} name. It should have the pattern '${pattern}'`,
  );
const badValue = (way, type, v, why, first) =>
  new Wrong(way, `${OWN}InvalidValue`, `value '${v}' can not be converted to type '${type}': ${why}`, first);
/** Python's int(), which also knows 0x1F and 1_000. */
const whole = (s) =>
  /^\s*[+-]?\d+(_\d+)*\s*$/.test(s)
    ? BigInt(s.replace(/[\s_+]/g, ''))
    : /^\s*\+?0(x[\da-f]+|b[01]+|o[0-7]+)\s*$/i.test(s)
      ? BigInt(s.replace(/[\s+]/g, '').toLowerCase())
      : null;

function baseType(way, t, pkg) {
  if (PRIMITIVE.test(t)) return { text: t, base: t };
  const bound = /^(w?string)<=(.*)$/.exec(t);
  if (bound) {
    const n = whole(bound[2]);
    if (n === null || n <= 0n)
      throw new Wrong(
        way + at(n === null ? 200 : 202, '__init__', 'raise ex'),
        'TypeError',
        `the upper bound of the string type '${t}' must be a valid integer value > 0`,
        n === null
          ? during(
              at(
                198,
                '__init__',
                'self.string_upper_bound = int(upper_bound_string)',
                `                          ~~~${'^'.repeat(20)}`,
              ),
              noInt(bound[2]),
            )
          : '',
      );
    return { text: t, base: bound[1], max: Number(n) };
  }
  const parts = t.split('/');
  const own = `${OWN}InvalidResourceName`;
  if (parts.length > 2)
    throw new Wrong(way + at(209, '__init__', 'raise InvalidResourceName(type_string)'), own, t);
  const name = parts.pop();
  const from = parts.length ? parts[0] : pkg;
  if (!fits(NAME, from))
    throw badName(way, 224, own, 'package', 'self.pkg_name, VALID_PACKAGE_NAME_PATTERN', from, NAME);
  if (!fits(BIG, name.replace(/_(Request|Response|Goal|Result|Feedback)$/, '')))
    throw badName(way, 228, own, 'message', 'self.type, VALID_MESSAGE_NAME_PATTERN', name, BIG);
  return { text: `${from}/${name}` };
}
function fullType(t, pkg) {
  if (!t.endsWith(']')) return baseType(BASE, t, pkg);
  const i = t.lastIndexOf('[');
  if (i < 0)
    throw new Wrong(
      TYPE +
        at(
          272,
          '__init__',
          `raise TypeError("the type %s ends with ']' but does not " % type_string +`,
          `                "contain a '['")`,
        ),
      'TypeError',
      `the type ${t} ends with ']' but does not contain a '['`,
      during(at(270, '__init__', "index = type_string.rindex('[')"), 'ValueError: substring not found'),
    );
  const size = t.slice(i + 1, -1);
  const upper = size.startsWith('<=');
  const n = size ? whole(upper ? size.slice(2) : size) : undefined;
  if (n === null || n <= 0n)
    throw new Wrong(
      TYPE + at(n === null ? 293 : 296, '__init__', 'raise ex'),
      'TypeError',
      `the size of array type '<=' must be a valid integer value > 0 optionally prefixed with '${t}' if it is only an upper bound`,
      n === null
        ? during(
            at(
              291,
              '__init__',
              'self.array_size = int(array_size_string)',
              `                  ~~~${'^'.repeat(19)}`,
            ),
            noInt(upper ? size.slice(2) : size),
          )
        : '',
    );
  const b = baseType(BASE, t.slice(0, i), pkg);
  return { ...b, element: b.text, text: b.text + t.slice(i), list: true, n: n && Number(n), upper };
}

/** One value in the file: the default of a field, or a constant. */
function oneValue(way, type, v) {
  const end = (line, ...l) => way + at(line, 'parse_primitive_value_string', ...l);
  const plain = (why) => ['raise InvalidValue(', '    primitive_type, value_string,', `    "${why}")`];
  if (type.base === 'bool') {
    const why = "must be either 'true' / '1' or 'false' / '0'";
    if (!/^(true|false|1|0)$/i.test(v)) throw badValue(end(749, ...plain(why)), 'bool', v, why);
  } else if (/^float/.test(type.base)) {
    const why = "must be a floating point number using '.' as the separator";
    if (!/^\s*[+-]?((\d+(_\d+)*\.?\d*|\.\d+)(e[+-]?\d+)?|inf|infinity|nan)\s*$/i.test(v))
      throw badValue(
        end(774, ...plain(why)),
        type.base,
        v,
        why,
        during(
          at(772, 'parse_primitive_value_string', 'return float(value_string)'),
          `ValueError: could not convert string to float: '${v}'`,
        ),
      );
  } else if (/string$/.test(type.base)) {
    const q = v.length > 1 && /^(["'])([^]*)\1$/.exec(v);
    const why = 'string inner quotes not properly escaped';
    if (q && new RegExp(`(?<!\\\\)${q[1]}`).test(q[2]))
      throw badValue(end(815, 'raise InvalidValue(', SHORT, `    '${why}')`), type.base, q[2], why);
    const text = q ? q[2] : v;
    if (type.max && text.length > type.max)
      throw badValue(
        end(826, 'raise InvalidValue(', SHORT, '    type_.string_upper_bound)'),
        type.text,
        text,
        `string must not exceed the maximum length of ${type.max} characters`,
      );
  } else {
    const small = !type.base.includes('int');
    const bits = small ? 8 : Number(/\d+/.exec(type.base)[0]);
    const signed = !small && !type.base.startsWith('u');
    const low = signed ? -(2n ** BigInt(bits - 1)) : 0n;
    const high = 2n ** BigInt(signed ? bits - 1 : bits) - 1n;
    const n = whole(v);
    if (n === null || n < low || n > high)
      throw badValue(
        end(n === null ? (small ? 764 : 800) : small ? 767 : 804, 'raise ex'),
        type.base,
        v,
        `must be a valid integer value >= ${low} and <= ${high}`,
        n === null
          ? during(
              at(small ? 759 : 795, 'parse_primitive_value_string', 'value = int(value_string)'),
              noInt(v),
            ) +
              during(
                at(small ? 762 : 798, 'parse_primitive_value_string', 'value = int(value_string, 0)'),
                noInt(v, 0),
              )
          : '',
      );
  }
}
function defaultValue(type, v) {
  const end = (line, ...l) => DEFAULT + at(line, 'parse_value_string', ...l);
  if (!type.base)
    throw new Wrong(
      end(
        680,
        'raise NotImplementedError(',
        `    "parsing string values into type '%s' is not supported" % type_)`,
      ),
      'NotImplementedError',
      `parsing string values into type '${type.text}' is not supported`,
    );
  if (!type.list) return oneValue(DEFAULT + VALUE, type, v);
  const why = "array value must start with '[' and end with ']'";
  if (!/^\[[^]*\]$/.test(v))
    throw badValue(
      end(641, 'raise InvalidValue(', '    type_, value_string,', `    "${why}")`),
      type.text,
      v,
      why,
    );
  const inner = v.slice(1, -1);
  const list = inner ? inner.split(/,(?=(?:[^"']*["'][^"']*["'])*[^"']*$)/).map((x) => x.trim()) : [];
  if (type.n && (type.upper ? list.length > type.n : list.length !== type.n))
    throw badValue(
      end(
        type.upper ? 662 : 656,
        'raise InvalidValue(',
        SHORT,
        '    (type_.array_size, len(value_strings)))',
      ),
      type.text,
      v,
      `array must have ${type.upper ? 'not more than' : 'exactly'} ${type.n} elements, not ${list.length}`,
    );
  list.forEach((x, i) => {
    try {
      oneValue('', { ...type, text: type.element }, x);
    } catch (e) {
      throw badValue(
        end(675, 'raise InvalidValue(', "    type_, value_string, 'element %u with %s' % (index, e))"),
        type.text,
        v,
        `element ${i} with ${e.message}`,
        e.first +
          during(
            at(673, 'parse_value_string', 'value = parse_primitive_value_string(base_type, element_string)') +
              e.way,
            `${e.kind}: ${e.message}`,
          ),
      );
    }
  });
}

/** One message, or one part of a service or an action. */
function message(pkg, name, text) {
  const fields = [];
  const constants = [];
  for (const raw of text.replace(/\t/g, ' ').split(/\r?\n/)) {
    const line = raw
      .replace(/#[^]*$/, '')
      .trimEnd()
      .replace(/^@optional */, '');
    if (!line) continue;
    const [, type, rest] = /^(\S*) *([^]*)$/.exec(line);
    if (!rest) {
      const e = new Wrong(
        at(548, inString, 'raise InvalidFieldDefinition(line)'),
        `${OWN}InvalidFieldDefinition`,
        line,
      );
      e.before = `Error with: ${pkg} ${name} ${line}`;
      throw e;
    }
    if (rest.includes('=')) {
      const [, id, v] = /^([^=]*?) *= *([^]*)$/.exec(rest);
      if (!PRIMITIVE.test(type))
        throw new Wrong(
          CONSTANT +
            at(
              339,
              '__init__',
              `raise TypeError("the constant type '%s' must be a primitive type" %`,
              '                primitive_type)',
            ),
          'TypeError',
          `the constant type '${type}' must be a primitive type`,
        );
      if (!fits(LOUD, id))
        throw badName(CONSTANT, 343, 'NameError', 'constant', 'name, VALID_CONSTANT_NAME_PATTERN', id, LOUD);
      oneValue(CONSTANT_VALUE, { base: type, text: type }, v);
      constants.push(id);
      continue;
    }
    const [, id, v] = /^(\S*) *([^]*)$/.exec(rest);
    try {
      const t = fullType(type, pkg);
      if (!fits(NAME, id))
        throw badName(FIELD, 378, 'NameError', 'field', 'name, VALID_FIELD_NAME_PATTERN', id, NAME);
      if (v) defaultValue(t, v);
    } catch (e) {
      if (e instanceof Wrong) e.before = `Error processing '${line}' of '${pkg}/${name}': '${e.message}'`;
      throw e;
    }
    fields.push(id);
  }
  baseType(
    SPEC +
      at(
        413,
        '__init__',
        'self.base_type = BaseType(',
        '                 ~~~~~~~~^',
        '    pkg_name + PACKAGE_NAME_MESSAGE_TYPE_SEPARATOR + msg_name)',
        `    ${'^'.repeat(58)}`,
      ),
    `${pkg}/${name}`,
    pkg,
  );
  for (const [list, what, line] of [
    [fields, 'field', 428],
    [constants, 'constant', 443],
  ]) {
    const twice = [...new Set(list.filter((x, i) => list.indexOf(x) !== i))].sort();
    if (twice.length)
      throw new Wrong(
        SPEC +
          at(
            line,
            '__init__',
            'raise ValueError(',
            `    'the ${what}s iterable contains duplicate names: %s' %`,
            `    ', '.join(sorted(duplicate_${what}_names)))`,
          ),
        'ValueError',
        `the ${what}s iterable contains duplicate names: ${twice.join(', ')}`,
      );
  }
}
const separators = (line, kind, text, ...more) =>
  new Wrong(
    at(
      line,
      `parse_${kind.toLowerCase()}_string`,
      `raise Invalid${kind}Specification(`,
      `    "${text}" %`,
      `    ${kind.toUpperCase()}_REQUEST_RESPONSE_SEPARATOR)`,
      ...more,
    ),
    `${OWN}Invalid${kind}Specification`,
    text.replace('%s', '---'),
  );
/** Goes through a file as the generator does. The first mistake, as Python prints it, or nothing. */
export function mistake(pkg, path, text) {
  const [, name, kind] = /([^/]+)\.(\w+)$/.exec(path);
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const cuts = lines.flatMap((l, i) => (l === '---' ? [i] : []));
  const piece = (i) => lines.slice(i ? cuts[i - 1] + 1 : 0, cuts[i]).join('\n');
  let way = { msg: MSG, srv: SRV, action: ACTION }[kind];
  const start = way;
  const parts = {
    msg: [['', '']],
    srv: [
      ['request', part(907, 'srv', 'request')],
      ['response', part(911, 'srv', 'response')],
    ],
    action: [
      ['goal', part(955, 'action', 'goal')],
      ['result', part(957, 'action', 'result')],
      ['feedback', part(959, 'action', 'feedback')],
    ],
  }[kind];
  try {
    if (kind === 'srv' && !cuts.length)
      throw separators(898, 'Service', "Could not find separator '%s' between request and response");
    if (kind === 'srv' && cuts.length > 1)
      throw separators(902, 'Service', "Could not find unique separator '%s' between request and response");
    if (kind === 'action' && cuts.length !== 2)
      throw separators(947, 'Action', "Number of '%s' separators nonconformant with action definition");
    parts.forEach(([what, more], i) => {
      way = start + more;
      message(pkg, what ? `${name}_${what[0].toUpperCase()}${what.slice(1)}` : name, what ? piece(i) : text);
    });
  } catch (e) {
    if (!(e instanceof Wrong)) throw e;
    return `${e.before && `${e.before}\n`}${e.first}${BEGIN}${way}${e.way}${e.kind}: ${e.message}\n`;
  }
  return '';
}
/** The same, as CMake passes it on: it keeps the lines that begin with a space, and wraps all others. */
export function badFile(p, x, text) {
  const build = `${p.cwd}/build/${x.name}`;
  const said = [
    wrap(
      `execute_process(/usr/bin/python3 -m rosidl_adapter --package-name ${x.name} --arguments-file ${build}/rosidl_adapter__arguments__${x.name}.json --output-dir ${build}/rosidl_adapter/${x.name} --output-file ${build}/rosidl_adapter/${x.name}.idls) returned error code 1:`,
    ),
    ...(text.match(/(?:^ .*\n)+|^\S.*$/gm) || []).map((l) => (l[0] === ' ' ? l.trimEnd() : wrap(l))),
  ].join('\n\n');
  return `CMake Error at /opt/ros/lyrical/share/rosidl_adapter/cmake/rosidl_adapt_interfaces.cmake:57 (message):\n${indent(said)}\n\nCall Stack (most recent call first):\n  ${CMAKE}:132 (rosidl_adapt_interfaces)\n${caller(p, x)}\n\n`;
}
