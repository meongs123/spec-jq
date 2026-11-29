import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jq } from '../src/index.js';

const run = (filter, input) => JSON.parse(JSON.stringify([...jq(filter, input)]));
const throws = (filter, input, value) => {
  assert.throws(() => run(filter, input), (e) => e.name === 'JqError' && e.value === value);
};

test('tostream emits leaf pairs and one closing marker per non-empty container', () => {
  assert.deepEqual(run('tostream', null), [[[], null]]);
  assert.deepEqual(run('tostream', 42), [[[], 42]]);
  assert.deepEqual(run('tostream', 'hi'), [[[], 'hi']]);
  assert.deepEqual(run('tostream', true), [[[], true]]);
  assert.deepEqual(run('tostream', []), [[[], []]]);
  assert.deepEqual(run('tostream', {}), [[[], {}]]);
  assert.deepEqual(run('tostream', [1, 2]), [[[0], 1], [[1], 2], [[1]]]);
  assert.deepEqual(run('tostream', { a: 1, b: [2, 3] }), [
    [['a'], 1],
    [['b', 0], 2],
    [['b', 1], 3],
    [['b', 1]],
    [['b']],
  ]);
  assert.deepEqual(run('tostream', { a: [] }), [[['a'], []], [['a']]]);
  assert.deepEqual(run('tostream', { a: {} }), [[['a'], {}], [['a']]]);
  assert.deepEqual(run('tostream', [[1], [2]]), [
    [[0, 0], 1],
    [[0, 0]],
    [[1, 0], 2],
    [[1, 0]],
    [[1]],
  ]);
  assert.deepEqual(run('tostream', { a: { b: { c: 5 } } }), [
    [['a', 'b', 'c'], 5],
    [['a', 'b', 'c']],
    [['a', 'b']],
    [['a']],
  ]);
});

test('fromstream rebuilds a value from a stream and emits each finished top-level value', () => {
  assert.deepEqual(run('fromstream([[0],1],[[1],2],[[1]])', null), [[1, 2]]);
  assert.deepEqual(run('fromstream([[],5])', null), [5]);
  assert.deepEqual(run('fromstream([[],[1,2]])', null), [[1, 2]]);
  assert.deepEqual(run('fromstream(empty)', null), []);
  assert.deepEqual(run('fromstream([[0],1],[[1],2])', null), []);
  assert.deepEqual(run('fromstream([[0],1],[[0]],[[0],2],[[0]])', null), [[1], [2]]);
  assert.deepEqual(run('fromstream([[],1],[ [],2])', null), [1, 2]);
  assert.deepEqual(run('fromstream([[0],5],[[0]],[[1],6],[[1]])', null), [[5], [null, 6]]);
  assert.deepEqual(run('fromstream([[5],9],[[5]])', null), [[null, null, null, null, null, 9]]);
  assert.deepEqual(run('fromstream([[0,0,0],7],[[0,0,0]],[[0,0]],[[0]])', null), [[[[7]]]]);
});

test('tostream and fromstream round-trip', () => {
  for (const value of [null, 0, 'x', false, [], {}, [1, [2, { x: 3 }]], { a: [], b: {}, c: [null] }]) {
    assert.deepEqual(run('[fromstream(tostream)]', value), [[value]]);
    assert.deepEqual(run('. as $dot | fromstream($dot | tostream) == $dot', value), [true]);
  }
});

test('truncate_stream cuts paths from the left and drops the rest', () => {
  const stream = '[[0],1],[[1,0],2],[[1,0]],[[1]]';
  assert.deepEqual(run(`[1 | truncate_stream(${stream})]`, null), [[[[0], 2], [[0]]]]);
  assert.deepEqual(run(`[0 | truncate_stream(${stream})]`, null), [
    [[[0], 1], [[1, 0], 2], [[1, 0]], [[1]]],
  ]);
  assert.deepEqual(run(`[2 | truncate_stream(${stream})]`, null), [[]]);
  assert.deepEqual(run(`[-1 | truncate_stream(${stream})]`, null), [
    [[[0], 1], [[0], 2], [[0]], [[1]]],
  ]);
  assert.deepEqual(run('. as $x | 1 | truncate_stream($x | tostream)', { a: { b: 1 } }), [[['b'], 1], [['b']]]);
  assert.deepEqual(run('fromstream(1 | truncate_stream([[0],1],[[1,0],2],[[1,0]],[[1]]))', null), [[2]]);
});

test('truncate_stream depth compares in jq order and slices like jq', () => {
  assert.deepEqual(run('[1.5 | truncate_stream([[0,0,0],7])]', null), [[[[0, 0], 7]]]);
  assert.deepEqual(run('[null | truncate_stream([[0,0],7])]', null), [[[[0, 0], 7]]]);
  assert.deepEqual(run('["a" | truncate_stream([[0,0],7])]', null), [[]]);
  assert.deepEqual(run('[[] | truncate_stream([[0,0],7])]', null), [[]]);
  assert.deepEqual(run('[-1 | truncate_stream([])]', null), [[[null]]]);
});

test('fromstream and truncate_stream raise jq errors on unstreamable items', () => {
  throws('fromstream(5)', null, 'Cannot index number with number (0)');
  throws('fromstream("x")', null, 'Cannot index string with number (0)');
  throws('fromstream(true)', null, 'boolean (true) has no length');
  throws('fromstream(["a",1])', null, 'array (["x"]) and string ("a") cannot be added');
  throws('fromstream([[null],1])', null, 'Cannot index null with null (null)');
  throws('fromstream([[[0]],1])', null, 'Cannot index null with array ([0])');
  throws('fromstream([[-1],5])', null, 'Out of bounds negative array index');
  throws('1 | truncate_stream(5)', null, 'Cannot index number with number (0)');
  throws('1 | truncate_stream("x")', null, 'Cannot index string with number (0)');
  throws('true | truncate_stream([[0],1])', null, 'Array/string slice indices must be integers');
  throws('0 | truncate_stream([5,1])', null, 'Cannot index number with object ({"start":0,"end":null})');
  assert.deepEqual(run('try fromstream(error("boom")) catch .', null), ['boom']);
  assert.deepEqual(run('try fromstream([[0],1],[[0]],error("boom")) catch .', null), [[1], 'boom']);
});

test('path mode: tostream and truncate_stream raise with result, fromstream at its first emit', () => {
  throws('path(tostream)', { a: 1 }, 'Invalid path expression with result [["a"],1]');
  throws('1 | path(truncate_stream([[0],1],[[1,0],2],[[1,0]],[[1]]))', null, 'Invalid path expression with result [[0],2]');
  throws('path(fromstream([[],5]))', null, 'Invalid path expression near attempt to access element "x" of {"x":5,"e":true}');
  assert.deepEqual(run('[path(fromstream(empty))]', null), [[]]);
  assert.deepEqual(run('[path(fromstream([[0],1]))]', null), [[]]);
});
