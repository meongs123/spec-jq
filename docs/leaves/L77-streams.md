# L77-streams

`tostream/0`, `fromstream/1` and `truncate_stream/1` are generator builtins, registered in
`src/builtins/streams.js`, after jq 1.8.2's `src/builtin.jq`.

`tostream` walks its input in post-order (each node's children before the node itself): a scalar or an empty
array or object gives `[path, value]`, and a non-empty array or object gives one closing marker, `[path of its
last child]`, after all of its descendants. The walk is iterative, over `entriesOf`'s keys, so object keys stay
in their insertion order.

`fromstream` runs its stream argument on the input and rebuilds values with one shared state step,
`{x: the value being built, e: whether to emit it}`: a two-element item sets the value at its path with
`setpath` (marking it for emission when the path is empty), any other item marks it for emission when its
path has length 1, so a closing marker at depth 1 emits the finished top-level value. Lengths use L18's
`length` (a number's length is its absolute value, a boolean has none) and `["x"] + path` uses L09's `+`,
so both raise jq's own errors on unstreamable items.

`truncate_stream` takes its depth from its input and runs its stream argument on null: an item whose path
is longer than the depth comes out with its path cut to start at the depth (L06's slice), the rest is
dropped. The comparison is L11's jq order, so a non-number depth behaves as jq's does (null and true pass
everything through to the slice, a string or an array drops everything).

In path mode, `tostream` and `truncate_stream` follow the identity rule (their outputs are fresh arrays,
so `path(f)` raises "Invalid path expression with result ...", as jq does). `fromstream` has a path-mode
generator that runs the same state step over the stream in path mode: the first item that would emit reads
`.x` of the built state, which is no path of the input, so it raises "Invalid path expression near attempt
to access element \"x\" of <state>", as jq's body does; a stream that never emits yields nothing.
