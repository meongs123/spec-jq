// L77-streams: the builtins tostream, fromstream(f) and truncate_stream(f) (DESIGN.md "Leaves"), after jq-1.8.2's
// src/builtin.jq (MIT licence):
//
//   def truncate_stream(stream):
//     . as $n | null | stream | . as $input | if (.[0]|length) > $n then setpath([0];$input[0][$n:]) else empty end;
//   def fromstream(i): {x: null, e: false} as $init |
//     foreach i as $i ($init
//     ; if .e then $init else . end
//     | if $i|length == 2
//       then setpath(["e"]; $i[0]|length==0) | setpath(["x"]+$i[0]; $i[1])
//       else setpath(["e"]; $i[0]|length==1) end
//     ; if .e then .x else empty end);
//   def tostream:
//     path(def r: (.[]?|r), .; r) as $p |
//     getpath($p) |
//     reduce path(.[]?) as $q ([$p, .]; [$p+$q]);
//
// tostream's definition walks every node in post-order (each node's children before the node itself): a scalar or an
// empty array or object gives [path, value], and a non-empty array or object gives one closing marker, [path of its
// last child], after all of its descendants. The walk below is that post-order, iterative, over entriesOf's keys.
//
// fromstream's state is {x: the value being built, e: whether to emit it}: a leaf pair [path, value] sets the value
// at the path (setpath) and marks it for emission when the path is empty; any other item marks it for emission when
// its path has length 1, which is how a closing marker at depth 1 emits the finished top-level value. The update is
// one shared step, used by the value mode and by the path mode alike.
//
// Path mode: tostream and truncate_stream have no paths generator, so the identity rule applies, as in jq (their
// outputs are fresh arrays, never identical to the input, so path(f) raises "Invalid path expression with result
// ..."). fromstream's path mode is jq's body in path mode: its extract reads .x of the built state, a value that is
// no path of the input, so the first item that would emit raises "Invalid path expression near attempt to access
// element \"x\" of <state>"; a stream that never emits yields nothing.

import { dumpTrunc } from '../core/dump.js';
import { evaluate, evaluatePaths } from '../core/eval.js';
import { JqError } from '../core/errors.js';
import { builtinOf, defineBuiltin, operatorOf } from '../core/registry.js';
import { isObject, newObject } from '../core/value.js';
import { indexValue, sliceValue } from '../eval/access.js';
import { compare } from '../eval/compare.js';
import { entriesOf } from '../eval/iterate.js';
import { setPath } from '../eval/setpath.js';

// jq's `length` (L18's builtin, looked up per call so load order never matters): a number's length is its absolute
// value, a boolean has none. Used for an item's length and a path's length, where those exact answers matter.
const jqLength = (value) => builtinOf('length', 0).fn(value);
// jq's `+` (L09's operator): ["x"] + path, whose error names a path that is no array.
const jqAdd = (a, b) => operatorOf('+')(a, b);

// --- tostream -------------------------------------------------------------------------------------------------------

// tostream's post-order walk, iterative: a frame holds the entries of the container it is expanding, or null before
// its first step; a scalar or an empty container yields [path, value] at once, a container yields its closing marker
// [[path of its last child]] once every entry has been walked.
function* tostream(input) {
  const stack = [{ value: input, path: [], entries: null, index: 0 }];
  while (stack.length > 0) {
    const frame = stack[stack.length - 1];
    if (frame.entries === null) {
      if (!Array.isArray(frame.value) && !isObject(frame.value)) {
        yield [frame.path, frame.value];
        stack.pop();
        continue;
      }
      frame.entries = entriesOf(frame.value);
      if (frame.entries.length === 0) {
        yield [frame.path, frame.value];
        stack.pop();
        continue;
      }
    }
    if (frame.index < frame.entries.length) {
      const [key, child] = frame.entries[frame.index];
      frame.index += 1;
      stack.push({ value: child, path: [...frame.path, key], entries: null, index: 0 });
    } else {
      const lastKey = frame.entries[frame.entries.length - 1][0];
      yield [[...frame.path, lastKey]];
      stack.pop();
    }
  }
}

// --- fromstream -----------------------------------------------------------------------------------------------------

// fromstream's fresh state: x the value being built, e whether to emit it, in that key order (an error message
// quotes the state, and jq writes it {"x":...,"e":...}).
function freshState() {
  const state = newObject();
  state.x = null;
  state.e = false;
  return state;
}

// One step of fromstream's foreach update on the stream item `item`, jq's definition above: an emitted state is
// reset first; a two-element item sets the value at its path (and marks it for emission when the path is empty),
// any other item marks the state for emission when its path has length 1.
function stepState(state, item) {
  if (state.e) state = freshState();
  if (jqLength(item) === 2) {
    const path = indexValue(item, 0);
    state = setPath(state, ['e'], jqLength(path) === 0);
    state = setPath(state, jqAdd(['x'], path), indexValue(item, 1));
  } else {
    state = setPath(state, ['e'], jqLength(indexValue(item, 0)) === 1);
  }
  return state;
}

function* fromstream(input, [stream]) {
  let state = freshState();
  for (const item of evaluate(stream.node, input, stream.env)) {
    state = stepState(state, item);
    if (state.e) yield state.x;
  }
}

// fromstream in path mode: the stream runs in path mode (its items are bound as values, as jq's foreach binds
// them), the update is the same step, and the extract's read of .x raises jq's invalid-path error on the first
// item that would emit, since the built state is no path of the input. A stream that never emits yields nothing
// (the trailing yield keeps this a generator, as its callers expect, while yielding nothing).
function* fromstreamPaths(pv, [stream]) {
  let state = freshState();
  for (const pair of evaluatePaths(stream.node, pv, stream.env)) {
    state = stepState(state, pair.value);
    if (state.e) {
      throw new JqError(`Invalid path expression near attempt to access element "x" of ${dumpTrunc(state)}`);
    }
  }
  yield* [];
}

// --- truncate_stream ------------------------------------------------------------------------------------------------

// truncate_stream's definition above: the depth is the input, the stream runs on null, and an item whose path is
// longer than the depth comes out with its path cut to start at the depth, the rest dropped.
function* truncateStream(input, [stream]) {
  const depth = input;
  for (const item of evaluate(stream.node, null, stream.env)) {
    const path = indexValue(item, 0);
    if (compare(jqLength(path), depth) > 0) yield setPath(item, [0], sliceValue(path, depth, null));
  }
}

defineBuiltin({ name: 'tostream', arity: 0, gen: tostream });
defineBuiltin({ name: 'fromstream', arity: 1, gen: fromstream, paths: fromstreamPaths });
defineBuiltin({ name: 'truncate_stream', arity: 1, gen: truncateStream });
