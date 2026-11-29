// L78-sql: INDEX, IN and JOIN over streams, objects and arrays.

import { test } from 'node:test';
import assert from 'node:assert';
import { jq } from '../src/index.js';

const run = (filter, input) => [...jq(filter, input)];
const fails = (filter, input, value) => assert.throws(() => run(filter, input), (e) => e.name === 'JqError' && e.value === value);
const failsDeep = (filter, input, value) => assert.throws(
  () => run(filter, input),
  (e) => e.name === 'JqError' && (assert.deepEqual(e.value, value), true),
);

test('INDEX files rows under tostring of the index, later rows replacing earlier ones', () => {
  assert.deepEqual(run('INDEX(.[]; .id)', [{ id: 1, v: 'a' }, { id: 2 }, { id: 1, v: 'b' }]), [
    { 1: { id: 1, v: 'b' }, 2: { id: 2 } },
  ]);
  assert.deepEqual(run('INDEX(.a[]; .)', { a: [1, 'x', true, null] }), [{ 1: 1, x: 'x', true: true, null: null }]);
  assert.deepEqual(run('INDEX(.[]; .a, (.a + 10))', [{ a: 1 }, { a: 2 }]), [
    { 1: { a: 1 }, 11: { a: 1 }, 2: { a: 2 }, 12: { a: 2 } },
  ]);
  assert.deepEqual(run('INDEX(.[]; .a)', [{ a: { x: 1 } }, { a: [1, 2] }]), [
    { '{"x":1}': { a: { x: 1 } }, '[1,2]': { a: [1, 2] } },
  ]);
  assert.deepEqual(run('INDEX(.[]; .a?)', [{ a: 1 }, { b: 2 }]), [{ 1: { a: 1 }, null: { b: 2 } }]);
  assert.deepEqual(run('INDEX(empty; .)', null), [{}]);
  assert.deepEqual(run('INDEX(.[]; empty)', [1, 2]), [{}]);
  assert.deepEqual(run('INDEX(.[]; .)', []), [{}]);
  assert.deepEqual(run('INDEX(.[]; .)', { a: 1, b: 2 }), [{ 1: 1, 2: 2 }]);
  assert.deepEqual(run('[1e3] | INDEX(.[]; .)', null), [{ 1000: 1000 }]);
});

test('INDEX errors', () => {
  fails('INDEX(.)', 5, 'Cannot iterate over number (5)');
  fails('INDEX(.)', 'ab', 'Cannot iterate over string ("ab")');
  fails('INDEX(.)', null, 'Cannot iterate over null (null)');
  fails('INDEX(error; .)', null, null);
  fails('[1] | INDEX(.[]; error)', null, 1);
  fails('INDEX(.[]; .a)', [{ a: 1 }, 2], 'Cannot index number with string ("a")');
});

test('IN is a lazy equality scan: true at the first match, false when the stream runs out', () => {
  assert.deepEqual(run('range(5;10) | IN(range(10))', null), [true, true, true, true, true]);
  assert.deepEqual(run('range(5;13) | IN(range(0;10;3))', null), [false, true, false, false, true, false, false, false]);
  assert.deepEqual(run('range(10;12) | IN(range(10))', null), [false, false]);
  assert.deepEqual(run('IN(range(10;20); range(10))', null), [false]);
  assert.deepEqual(run('IN(range(5;20); range(10))', null), [true]);
  assert.deepEqual(run('5 | IN(empty)', null), [false]);
  assert.deepEqual(run('IN(empty; 1)', null), [false]);
  assert.deepEqual(run('IN(1; empty)', null), [false]);
  assert.deepEqual(run('null | IN(null, 1)', null), [true]);
  assert.deepEqual(run('"1" | IN(1, "1")', null), [true]);
  assert.deepEqual(run('{"a":[1,2]} | IN({"a":[1,2]}, {"a":[1,3]})', null), [true]);
  assert.deepEqual(run('1 | IN(1, error)', null), [true]);
  assert.deepEqual(run('1 | IN(range(0; infinite))', null), [true]);
  assert.deepEqual(run('IN(1, error; 1)', null), [true]);
  assert.deepEqual(run('nan | IN(nan)', null), [false]);
  assert.deepEqual(run('IN((2,1); (1, error))', null), [true]);
  assert.deepEqual(run('IN([1,2][]; 2)', null), [true]);
});

test('IN errors propagate when reached', () => {
  fails('5 | IN(1, error)', null, 5);
  fails('IN(5, error; 1)', null, null);
  fails('IN(1; error, 1)', null, null);
  fails('IN((1,2); (error, 1))', null, null);
  fails('5 | IN(error)', null, 5);
});

test('JOIN pairs each row with its indexed match', () => {
  assert.deepEqual(run('JOIN({"0":[0,"abc"],"1":[1,"bcd"],"2":[2,"def"],"3":[3,"efg"],"4":[4,"fgh"]}; .[0]|tostring)', [[5, 'foo'], [3, 'bar'], [1, 'foobar']]), [
    [[[5, 'foo'], null], [[3, 'bar'], [3, 'efg']], [[1, 'foobar'], [1, 'bcd']]],
  ]);
  assert.deepEqual(run('[{"id":"a"},{"id":"b"}] | JOIN({"a":1,"b":2}; .id)', null), [
    [[{ id: 'a' }, 1], [{ id: 'b' }, 2]],
  ]);
  assert.deepEqual(run('{"x":"a"} | JOIN({"a":1}; .)', null), [[['a', 1]]]);
  assert.deepEqual(run('[1,2] | JOIN({"1":10,"2":20}; .[]; tostring)', null), [[1, 10], [2, 20]]);
  assert.deepEqual(run('[0,1,5] | JOIN([10,20]; .)', null), [[[0, 10], [1, 20], [5, null]]]);
  assert.deepEqual(run('["a"] | JOIN(null; .)', null), [[['a', null]]]);
  assert.deepEqual(run('[[1,2,3]] | JOIN([10,20,30]; .[0]; {start:0,end:1})', null), [[[1, 2, 3], [10]]]);
  assert.deepEqual(run('[] | JOIN({"a":1}; .)', null), [[]]);
  assert.deepEqual(run('{"b":"x","a":"y"} | JOIN({"x":1,"y":2}; .)', null), [[['x', 1], ['y', 2]]]);
});

test('JOIN collects every output of idx into the one pair, and runs join on it', () => {
  assert.deepEqual(run('[1] | JOIN({"1":"a","2":"b"}; tostring, "2")', null), [[[1, 'a', 'b']]]);
  assert.deepEqual(run('[1] | JOIN({"1":10,"2":20}; .[]; tostring, "2"; add)', null), [31]);
  assert.deepEqual(run('[{"id":1},{"id":2}] | JOIN({"1":10}; .id|tostring|empty)', null), [
    [[{ id: 1 }], [{ id: 2 }]],
  ]);
  assert.deepEqual(run('[1] | JOIN({"1":10}; .[]; tostring; ., .)', null), [[1, 10], [1, 10]]);
  assert.deepEqual(run('[1] | JOIN({"1":10}; .[]; tostring; empty)', null), []);
  assert.deepEqual(run('[1] | JOIN({"1":10},{"1":99}; tostring)', null), [[[1, 10]], [[1, 99]]]);
  assert.deepEqual(run('{"k":"a"} | JOIN({"a":1,"b":2}; (.k, "b"); .)', null), [['a', 1], ['b', 2]]);
});

test('JOIN errors', () => {
  fails('5 | JOIN({}; .)', null, 'Cannot iterate over number (5)');
  fails('5 | JOIN(error; .)', null, 5);
  fails('[1] | JOIN(5; .)', null, 'Cannot index number with number (1)');
  fails('[1] | JOIN({"1":10}; .)', null, 'Cannot index object with number (1)');
  fails('["a","b"] | JOIN([10,20]; .)', null, 'Cannot index array with string ("a")');
  fails('[{"id":null}] | JOIN({"null":7}; .id)', null, 'Cannot index object with null (null)');
  fails('[0] | JOIN("ab"; .)', null, 'Cannot index string with number (0)');
  failsDeep('[1] | JOIN(error; .[]; tostring)', null, [1]);
  failsDeep('[1] | JOIN({"1":10}; error; tostring)', null, [1]);
  fails('[1] | JOIN({"1":10}; .[]; error)', null, 1);
  failsDeep('[1] | JOIN({"1":10}; .[]; tostring; error)', null, [1, 10]);
  fails('[1,2] | JOIN({"1":10}; .)', null, 'Cannot index object with number (1)');
});

test('walk with IN, the jq.test case', () => {
  assert.deepEqual(run('walk(select(IN({}, []) | not))', { a: 1, b: [] }), [{ a: 1 }]);
});
