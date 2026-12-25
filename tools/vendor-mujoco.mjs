// node tools/vendor-mujoco.mjs DIR   Copies MuJoCo for the browser into
// site/vendor/mujoco. DIR is an unpacked copy of the official npm package:
//   npm pack @mujoco/mujoco   and then unpack the file
// One thing is changed: the binding layer of Emscripten builds two kinds of
// functions from text, which a strict Content-Security-Policy forbids. Here
// they are ordinary functions that do the same, as with the Emscripten option
// -sDYNAMIC_EXECUTION=0.
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const dir = process.argv[2];
const out = new URL('../site/vendor/mujoco/', import.meta.url);
if (!dir) {
  console.log('Which folder?');
  process.exit(1);
}
let js = await readFile(join(dir, 'mujoco.js'), 'utf8');
const swap = (from, to) => {
  if (js.split(from).length !== 2) throw new Error(`not found exactly once: ${from.slice(0, 80)}`);
  js = js.replace(from, () => to);
};
swap(
  'let[args,invokerFnBody]=createJsInvoker(argTypes,isClassMethodFunc,returns,isAsync);var invokerFn=new Function(...args,invokerFnBody)(...closureArgs);',
  'var firstArg=isClassMethodFunc?2:1;var invokerFn=function(...jsArgs){checkArgCount(jsArgs.length,minArgs,expectedArgCount,humanName,throwBindingError);var destructors=needsDestructorStack?[]:null;var wired=[cppTargetFunc];if(isClassMethodFunc){wired.push(argTypes[1]["toWireType"](destructors,this))}for(var i=0;i<expectedArgCount;++i){wired.push(argTypes[i+2]["toWireType"](destructors,jsArgs[i]))}var rv=cppInvokerFunc(...wired);if(needsDestructorStack){runDestructors(destructors)}else{for(var i=isClassMethodFunc?1:2;i<argTypes.length;++i){if(argTypes[i].destructorFunction!==null){argTypes[i].destructorFunction(i===1?wired[1]:wired[firstArg+i-2])}}}if(returns){return argTypes[0]["fromWireType"](rv)}};',
);
const a = js.indexOf('var functionBody=`return function (obj, func, destructorsRef, args) {');
const b = js.indexOf('var functionName=`methodCaller<(', a);
if (a < 0 || b < 0) throw new Error('the method caller was not found');
js = `${js.slice(0, a)}var invokerFunction=(obj,func,destructorsRef,args)=>{var offset=0;var values=[];for(var i=0;i<argCount;++i){values.push(types[i].readValueFromPointer(args+offset));offset+=types[i].argPackAdvance}var rv=kind===1?Reflect.construct(func,values):kind===0?func.call(obj,...values):func.call(...values);if(!retType.isVoid){return emval_returnValue(retType,destructorsRef,rv)}};${js.slice(b)}`;
if (/new Function\(/.test(js)) throw new Error('there is still a function made from text');
if (!js.startsWith('// Changed for NodeToRobot'))
  js = `// Changed for NodeToRobot: see tools/vendor-mujoco.mjs.\n${js}`;
await mkdir(out, { recursive: true });
await writeFile(new URL('mujoco.js', out), js);
await copyFile(join(dir, 'mujoco.wasm'), new URL('mujoco.wasm', out));
console.log('done');
