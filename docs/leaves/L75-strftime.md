# L75-strftime

`strftime/1`, `todate/0` and `todateiso8601/0` are value builtins, registered in
`src/builtins/strftime.js`. They write UTC strings as jq 1.8.2's glibc `strftime` does, in the C locale.

`strftime(fmt)` takes a number of seconds since the epoch or a gmtime array. A number is broken down by
L74's `gmtime` (truncated toward zero, the same range error), so its fraction never shows. An array is read
as `gmtime` writes it — a full year, months 0–11 — its missing fields 0 (the year 1900), the year taken as
value − 1900 truncated toward zero (so 1890.4 reads as 1891) and the other fields truncated toward zero,
then normalised (13 months are a year and a month, day 0 the day before the 1st) before any conversion runs;
a non-number element, nan included, raises `strftime/1 requires parsed datetime inputs`. The format is the
C string up to its first NUL. Every C99 conversion is written, plus `%s`, `%k`, `%l`, `%P`, `%h`, `%D`,
`%F`, `%R`, `%T`; `%Z` writes `GMT`, `%z` writes `+0000`. The `%E` and `%O` modifiers, the `-`, `_`, `0`,
`^` and `#` flags and a width follow glibc, including its literal leftovers for conversions it does not
take a modifier for, and `%z`'s double padding. A `-` drops a conversion's default width (an explicit width
still space-pads); the other flags keep it. A `^` upper-cases a leftover's conversion letter; a `#` does so
only for `%Eb` and `%Eh`. An output longer than `length(format) + 99` bytes raises
`strftime/1: unknown system failure`. A format that is no string raises `strftime/1 requires a string
format`: a number is converted before the format is checked (jq's gmtime error wins over a bad format), an
array after it (a bad format wins over a bad element).

`todate` and `todateiso8601` are both `strftime("%Y-%m-%dT%H:%M:%SZ")`: jq 1.8.2 answers them identically
on every input probed, fractions included (the fraction is dropped, never printed).

`%Y` never zero-pads (year 5 writes `5`, year −1 writes `-1`); `%y` is the year mod 100, `%C` the year
floored over 100; `%G`, `%g` and `%V` are the ISO-8601 week year and week.

Years outside 1000–9999, epochs past ±2^53 and the C overflow of an array field past the 32-bit int are out
of scope (DESIGN.md "Time past its subset"); the code follows the repo's saturating int conversion there,
where jq follows C's.
