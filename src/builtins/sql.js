// L78-sql: the SQL-style builtins INDEX, IN and JOIN (jq-1.8.2 src/builtin.jq at tag jq-1.8.2):
//   def INDEX(stream; idx_expr): reduce stream as $row ({}; .[$row|idx_expr|tostring] = $row);
//   def INDEX(idx_expr): INDEX(.[]; idx_expr);
//   def JOIN($idx; idx_expr): [.[] | [., $idx[idx_expr]]];
//   def JOIN($idx; stream; idx_expr): stream | [., $idx[idx_expr]];
//   def JOIN($idx; stream; idx_expr; join_expr): stream | [., $idx[idx_expr]] | join_expr;
//   def IN(s): any(s == .; .);
//   def IN(src; s): any(src == s; .);
//
// Assignment (L30) is not landed, so INDEX is not the body form: the object is built here, key by key, with
// tostring of each index value (a string as it is, anything else its dump, L48's tostring). The rest follows
// the definitions above directly: $idx is the outermost loop (a $ parameter binds once per output of its
// argument), IN scans lazily (the first equal pair is the answer and nothing further is pulled, so an error
// past a match is never reached and an infinite stream that contains the input still answers), and a JOIN
// pair is one array (the row, then one element for each output of idx on it: a row whose idx yields nothing
// is a one-element array, one whose idx yields twice is a three-element array).

import { dump } from '../core/dump.js';
import { evaluate } from '../core/eval.js';
import { defineBuiltin } from '../core/registry.js';
import { newObject } from '../core/value.js';
import { indexValue } from '../eval/access.js';
import { equals } from '../eval/compare.js';
import { entriesOf } from '../eval/iterate.js';

/** tostring of `value`: a string as it is, anything else its JSON text. */
function tostring(value) {
  return typeof value === 'string' ? value : dump(value);
}

// INDEX over `rows`: each row is filed under every output of `idx` on it, a later row replacing an earlier one
// under a key it sets again, in place. An empty stream gives {}.
function indexRows(rows, idx) {
  const out = newObject();
  for (const row of rows) {
    for (const key of evaluate(idx.node, row, idx.env)) out[tostring(key)] = row;
  }
  return out;
}

function* index1(input, args) {
  yield indexRows(entriesOf(input).map(([, value]) => value), args[0]);
}

function* index2(input, args) {
  yield indexRows(evaluate(args[0].node, input, args[0].env), args[1]);
}

// IN(s): the input equals an output of s. IN(src; s): an output of src equals an output of s, src re-run
// for each output of s: `==` runs its right side outermost (core/eval.js evaluateBinary), so the pair
// (1, 1) of IN((2,1); (1, error)) is reached before the error, and the answer is true.
function* in1(input, args) {
  for (const value of evaluate(args[0].node, input, args[0].env)) {
    if (equals(value, input)) {
      yield true;
      return;
    }
  }
  yield false;
}

function* in2(input, args) {
  for (const right of evaluate(args[1].node, input, args[1].env)) {
    for (const left of evaluate(args[0].node, input, args[0].env)) {
      if (equals(left, right)) {
        yield true;
        return;
      }
    }
  }
  yield false;
}

// JOIN's `[., $idx[idx]]`: the row, then one element for each output of `idx` on it.
function pair(idx, row, idxFilter) {
  const out = [row];
  for (const key of evaluate(idxFilter.node, row, idxFilter.env)) out.push(indexValue(idx, key));
  return out;
}

function* join2(input, args) {
  for (const idx of evaluate(args[0].node, input, args[0].env)) {
    const out = [];
    for (const [, row] of entriesOf(input)) out.push(pair(idx, row, args[1]));
    yield out;
  }
}

function* join3(input, args) {
  for (const idx of evaluate(args[0].node, input, args[0].env)) {
    for (const row of evaluate(args[1].node, input, args[1].env)) yield pair(idx, row, args[2]);
  }
}

function* join4(input, args) {
  for (const idx of evaluate(args[0].node, input, args[0].env)) {
    for (const row of evaluate(args[1].node, input, args[1].env)) {
      yield* evaluate(args[3].node, pair(idx, row, args[2]), args[3].env);
    }
  }
}

defineBuiltin({ name: 'INDEX', arity: 1, gen: index1 });
defineBuiltin({ name: 'INDEX', arity: 2, gen: index2 });
defineBuiltin({ name: 'IN', arity: 1, gen: in1 });
defineBuiltin({ name: 'IN', arity: 2, gen: in2 });
defineBuiltin({ name: 'JOIN', arity: 2, gen: join2 });
defineBuiltin({ name: 'JOIN', arity: 3, gen: join3 });
defineBuiltin({ name: 'JOIN', arity: 4, gen: join4 });
