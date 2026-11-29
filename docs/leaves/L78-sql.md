# L78-sql — INDEX, IN, JOIN

Parents: L12-call, L08-collections, L07-iterate.

## Builtins

- `INDEX/1`, `INDEX/2`, `IN/1`, `IN/2`, `JOIN/2`, `JOIN/3`, `JOIN/4`
  (`src/builtins/sql.js`).

## Semantics (jq 1.8.2)

jq defines all seven in `src/builtin.jq` at tag `jq-1.8.2`:

```
def INDEX(stream; idx_expr): reduce stream as $row ({}; .[$row|idx_expr|tostring] = $row);
def INDEX(idx_expr): INDEX(.[]; idx_expr);
def JOIN($idx; idx_expr): [.[] | [., $idx[idx_expr]]];
def JOIN($idx; stream; idx_expr): stream | [., $idx[idx_expr]];
def JOIN($idx; stream; idx_expr; join_expr): stream | [., $idx[idx_expr]] | join_expr;
def IN(s): any(s == .; .);
def IN(src; s): any(src == s; .);
```

Assignment (L30) is not landed, so `INDEX` is not the body form: the object
is built here, key by key, with `tostring` of each index value (a string as
it is, anything else its `dump`, L48's `tostring`). The rest follows the
definitions above directly:

- `INDEX` files each row under **every** output of `idx` on it (a row whose
  idx yields nothing is filed nowhere; one whose idx yields twice is filed
  twice), a later row replacing an earlier one under a key it sets again, in
  place. An empty stream gives `{}`. Keys are `tostring` of the index
  expression, in the order rows first set them, integer-like keys included
  (DESIGN.md, "Arrays and streams"). `INDEX/1` iterates its input, so a
  non-iterable input raises `Cannot iterate over <type> (<value>)`.
- `IN` scans lazily, as `any` does (L33): the first equal pair is the
  answer and nothing further is pulled from the stream or the condition, so
  an error past a match is never reached and an infinite stream that
  contains the input still answers (`1 | IN(range(0; infinite))` is `true`).
  `IN/2` re-runs `src` for each output of `s`, as `==` runs its right side
  outermost (`evaluateBinary`, core): the pair (1, 1) of `IN((2,1); (1, error))`
  is reached before the error, so the answer is `true`, while
  `IN((1,2); (error, 1))` raises. Equality is jq's `==` (`equals`, L11): `nan`
  equals nothing, not even itself.
- `JOIN`'s pair is **one** array: the row, then one element for each output
  of `idx` on it. A row whose idx yields nothing is a one-element array, one
  whose idx yields twice is a three-element array (`[1] |
  JOIN({"1":"a","2":"b"}; tostring, "2")` gives `[[1,"a","b"]]`). `$idx` is
  the outermost loop: a `$` parameter binds once per output of its argument,
  so a multi-output `$idx` runs the whole join once per value. `JOIN/2`
  collects all pairs into one array and yields it once, so an error midway
  yields nothing; `JOIN/3` yields one pair per stream output and `JOIN/4`
  runs `join_expr` on each pair. The index itself is raw `.[k]` (`indexValue`,
  L06): no `tostring` — an object indexed by a number raises `Cannot index
  object with number (1)`, a missing key gives `null`.

## Errors

- `INDEX` on a non-iterable input (arity 1) or a stream that raises:
  the stream's error, before any output (the single object is yielded only
  once the stream is exhausted).
- An error of `idx` on a row propagates; an error of `IN`'s stream
  propagates when reached, after a match never.
- `JOIN`: `$idx` is evaluated before the input is iterated (`5 |
  JOIN(error; .)` raises the input, `5`, not the iterate error); a
  non-iterable input to `JOIN/2` raises `Cannot iterate over <type>
  (<value>)`; indexing `$idx` by a key of the wrong kind raises
  `Cannot index <type> with <type> (<key>)`; errors of the stream, of `idx`
  and of `join_expr` propagate when reached, `join_expr`'s error raising the
  pair it ran on.
