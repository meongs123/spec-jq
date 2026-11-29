// L75-strftime: strftime(fmt), todate and todateiso8601 write UTC strings as jq 1.8.2's glibc strftime does,
// from a number of seconds or a gmtime array. The expectations below were all read off the jq-1.8.2 binary.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jq } from '../src/index.js';

const run = (filter, input) => [...jq(filter, input)];
const fails = (filter, input, value) => assert.throws(() => run(filter, input), (e) => e.name === 'JqError' && e.value === value);

// [filter, input, expected outputs]
const CASES = [
  // The public examples (examples/L75-strftime.json).
  ['strftime("%Y-%m-%dT%H:%M:%SZ")', [2015, 2, 5, 23, 51, 47, 4, 63], ['2015-03-05T23:51:47Z']],
  ['strftime("%A, %B %d, %Y")', 1435677542.822351, ['Tuesday, June 30, 2015']],
  ['strftime("%Y-%m-%dT%H:%M:%SZ")', [2024, 2, 15], ['2024-03-15T00:00:00Z']],
  // Every conversion on one timestamp (2015-06-30T15:19:02Z, a Tuesday).
  ['strftime("%Y|%y|%m|%d|%e|%H|%I|%k|%l|%M|%S|%p|%P")', 1435677542,
    ['2015|15|06|30|30|15|03|15| 3|19|02|PM|pm']],
  ['strftime("%A|%a|%B|%b|%h|%j|%U|%W|%w|%u|%C|%G|%g|%V")', 1435677542,
    ['Tuesday|Tue|June|Jun|Jun|181|26|26|2|2|20|2015|15|27']],
  ['strftime("%Z|%z|%s|%n|%t|%%")', 1435677542, ['GMT|+0000|1435677542|\n|\t|%']],
  ['strftime("%c")', 1425599507, ['Thu Mar  5 23:51:47 2015']],
  ['strftime("%x|%X|%r|%D|%F|%T|%R")', 1425599507,
    ['03/05/15|23:51:47|11:51:47 PM|03/05/15|2015-03-05|23:51:47|23:51']],
  // Midnight, noon, 1am: the 12-hour clock.
  ['strftime("%I|%p|%P|%H|%k|%l")', 0, ['12|AM|am|00| 0|12']],
  ['strftime("%I|%p|%P|%H|%k|%l")', 43200, ['12|PM|pm|12|12|12']],
  ['strftime("%I|%p|%P|%H|%k|%l")', 3600, ['01|AM|am|01| 1| 1']],
  // Week numbers: 2015-01-01 is a Thursday, 2015-01-04 a Sunday, 2023-01-01 a Sunday in ISO week 52 of 2022.
  ['strftime("%Y-%m-%d %a %U %W %V %G %g %u %j")', 1420070400, ['2015-01-01 Thu 00 00 01 2015 15 4 001']],
  ['strftime("%Y-%m-%d %a %U %W %V %G %g %u %j")', 1420329600, ['2015-01-04 Sun 01 00 01 2015 15 7 004']],
  ['strftime("%Y-%m-%d %a %U %W %V %G %g %u %j")', 1672531200, ['2023-01-01 Sun 01 00 52 2022 22 7 001']],
  ['strftime("%Y-%m-%d %a %V %G %g")', 1577664000, ['2019-12-30 Mon 01 2020 20']],
  ['strftime("%Y-%m-%d %a %V %G %g")', 1609459200, ['2021-01-01 Fri 53 2020 20']],
  ['strftime("%Y-%m-%d %a %V %G %g")', 1703980800, ['2023-12-31 Sun 52 2023 23']],
  // Leap years: 2000 and 2024 leap, 1900 and 2100 not.
  ['strftime("%Y-%m-%d %j")', 951782400, ['2000-02-29 060']],
  ['strftime("%Y-%m-%d")', [2100, 1, 29], ['2100-03-01']],
  ['strftime("%Y-%m-%d")', [1900, 1, 29], ['1900-03-01']],
  ['strftime("%Y-%m-%d %j")', [2020, 11, 31], ['2020-12-31 366']],
  ['strftime("%Y-%m-%d %j")', [2019, 11, 31], ['2019-12-31 365']],
  // Epoch boundaries and small years: %Y never zero-pads, %y is the year mod 100, %C floors.
  ['strftime("%Y|%y|%C")', 0, ['1970|70|19']],
  ['strftime("%Y|%y|%C|%G|%g|%V")', -62009366400, ['5|05|0|4|04|53']],
  ['strftime("%Y|%y|%C")', -62167219200, ['0|00|0']],
  ['strftime("%Y|%y|%C")', -62167219201, ['-1|99|-1']],
  ['strftime("%Y-%m-%d")', 253402300799, ['9999-12-31']],
  ['strftime("%Y")', 253402300800, ['10000']],
  // Fractions truncate toward zero and never show.
  ['strftime("%H:%M:%S|%s")', -1.5, ['23:59:59|-1']],
  ['strftime("%S|%s")', 0.999, ['00|0']],
  ['strftime("%S|%s")', -0.5, ['00|0']],
  // todate and todateiso8601 answer identically, fractions included.
  ['todate', 0, ['1970-01-01T00:00:00Z']],
  ['todateiso8601', 0, ['1970-01-01T00:00:00Z']],
  ['todate', 0.5, ['1970-01-01T00:00:00Z']],
  ['todateiso8601', 0.999999999, ['1970-01-01T00:00:00Z']],
  ['todate', -1, ['1969-12-31T23:59:59Z']],
  ['todateiso8601', 253402300799.999, ['9999-12-31T23:59:59Z']],
  ['todate', [2015, 2, 5], ['2015-03-05T00:00:00Z']],
  ['todateiso8601', [10000, 0, 1], ['10000-01-01T00:00:00Z']],
  // Arrays normalise before any conversion runs; carried weekday and day of the year are ignored.
  ['strftime("%Y-%m-%d")', [2015, 13, 5, 0, 0, 0], ['2016-02-05']],
  ['strftime("%Y-%m-%d")', [2015, 1, 32, 0, 0, 0], ['2015-03-04']],
  ['strftime("%Y-%m-%d %H:%M:%S")', [2015, 2, 5, 25, 61, 61], ['2015-03-06 02:02:01']],
  ['strftime("%Y-%m-%d")', [], ['1899-12-31']],
  ['strftime("%Y-%m-%d")', [0], ['-1-12-31']],
  ['strftime("%Y-%m-%d")', [1], ['0-12-31']],
  ['strftime("%Y-%m-%d")', [2015], ['2014-12-31']],
  ['strftime("%Y-%m-%d")', [2015, 2], ['2015-02-28']],
  ['strftime("%Y-%m-%d %H:%M:%S %w %j")', [2015, 2, 5, 23, 51, 47, 0, 0], ['2015-03-05 23:51:47 4 064']],
  ['strftime("%S")', [2015, 2, 5, 23, 51, 47.9], ['47']],
  ['strftime("%Y-%m-%d")', [1890.4, 11, 20, 12], ['1891-12-20']],
  ['strftime("%Y-%m-%d")', [1890.9, 0, 1], ['1891-01-01']],
  ['strftime("%Y-%m-%d")', [0.9, 0, 1], ['1-01-01']],
  ['strftime("%Y-%m-%d")', [1899.5, 0, 1], ['1900-01-01']],
  ['strftime("%s")', [2015, 2, 5, 23, 51, 47], ['1425599507']],
  ['strftime("%s")', [1969, 11, 31, 23, 59, 59], ['-1']],
  ['strftime("%Y")', [1, 2], ['1']],
  // Flags, widths and case: the last pad flag wins, - still pads an explicit width with spaces.
  ['strftime("%-m|%_m|%0m|%5m|%05m|%-5m|%_5m")', 1425599507, ['3| 3|03|00003|00003|    3|    3']],
  ['strftime("%-d|%_d|%05d|%-e|%_e|%05e")', 1425599507, ['5| 5|00005|5| 5|00005']],
  ['strftime("%^B|%^b|%^A|%#B|%#a|%#p|%#P|%#Z|%^P")', 1425599507,
    ['MARCH|MAR|THURSDAY|MARCH|THU|pm|pm|gmt|pm']],
  ['strftime("%^#p|%#^p|%^#B")', 1425599507, ['pm|pm|MARCH']],
  ['strftime("%10B|%-10B|%010B|%10p|%5%|%5n|%30c|%030c")', 1425599507,
    ['     March|     March|00000March|        PM|    %|    \n|      Thu Mar  5 23:51:47 2015|000000Thu Mar  5 23:51:47 2015']],
  ['strftime("%^c|%#c|%#r")', 1425599507, ['THU MAR  5 23:51:47 2015|Thu Mar  5 23:51:47 2015|11:51:47 PM']],
  ['strftime("%5Y|%05Y|%_5Y|%-5Y")', -62167219201, ['-0001|-0001|   -1|   -1']],
  ['strftime("%5s|%05s")', -1, ['   -1|000-1']],
  ['strftime("%z|%-z|%_z|%05z|%10z|%-5z|%5z")', 1425599507,
    ['+0000|+0|+   0|0000+00000|         +0000000000|    +    0|    +00000']],
  ['strftime("%1z|%2z|%3z|%4z|%6z|%01z|%02z|%-2z|%_2z")', 1425599507,
    ['+0000| +0000|  +0000|   +0000|     +000000|+0000|0+0000| + 0| +   0']],
  ['strftime("%^q|%^5q|%^05q|%^5Em|%^5Ed|%^5Oq|%^5Oc")', 1425599507,
    ['%^Q| %^5Q|%^05Q|%^5EM|%^5ED|%^5OQ|%^5OC']],
  ['strftime("%#q|%#5q|%#Em|%#Eq|%^#q|%#^q|%^#Em|%#^Em")', 1425599507,
    ['%#q| %#5q|%#Em|%#Eq|%^#Q|%#^Q|%^#EM|%#^EM']],
  ['strftime("%#Eb|%#Eh|%#Ea|%#9Eb|%#05Eb|%#-Eb|%^#Eb|%#Eb|%#Ob|%#Oa")', 1425599507,
    ['%#EB|%#EH|%#Ea|    %#9EB|%#05EB|%#-EB|%^#EB|%#EB|MAR|%#Oa']],
  ['strftime("%-1m|%-2m|%-5m|%-1l|%-2l|%-5l|%-1d|%-1e|%-1j|%-1Y|%-5Y|%-1B|%-1c")', 1425599507,
    ['3| 3|    3|11|11|   11|5|5|64|2015| 2015|March|Thu Mar  5 23:51:47 2015']],
  // %E and %O: only the conversions glibc takes them for convert; the rest stay literal.
  ['strftime("%EC|%Ey|%EY|%Ec|%Ex|%EX|%Ed")', 1425599507, ['20|15|2015|Thu Mar  5 23:51:47 2015|03/05/15|23:51:47|%Ed']],
  ['strftime("%Od|%Om|%OH|%OS|%Ou|%Oy|%Oc|%Ox|%OY")', 1425599507,
    ['05|03|23|47|4|15|%Oc|%Ox|%OY']],
  ['strftime("%E%|%O%|%En|%On")', 1425599507, ['%|%|\n|\n']],
  // Unknown conversions stay literal, width-padded.
  ['strftime("%Q|%q|%1|%|abc%|% |100% sure|%Y%%|%%Y")', 0,
    ['%Q|%q|%1|%|abc%|% |100% sure|1970%|%Y']],
  ['strftime("%05Q|%-5Q|%5E|%5Ed")', 1425599507, ['0%05Q| %-5Q| %5E| %5Ed']],
  ['strftime("%E|%O|%_E|%-O")', 1425599507, ['%E|%O|%_E|%-O']],
  // The output cap: length(format) + 99 bytes, no more.
  ['strftime("")', 0, ['']],
  ['strftime("é%Y")', 0, ['é1970']],
];

test('strftime, todate and todateiso8601 match jq 1.8.2', () => {
  for (const [filter, input, expected] of CASES) assert.deepEqual(run(filter, input), expected, filter);
});

test('strftime errors, letter for letter', () => {
  fails('strftime("%Y")', 'x', 'strftime/1 requires parsed datetime inputs');
  fails('strftime("%Y")', null, 'strftime/1 requires parsed datetime inputs');
  fails('strftime("%Y")', true, 'strftime/1 requires parsed datetime inputs');
  fails('strftime("%Y")', {}, 'strftime/1 requires parsed datetime inputs');
  fails('strftime("%Y")', ['a', 1, 2, 3, 4, 5, 6, 7], 'strftime/1 requires parsed datetime inputs');
  fails('strftime("%Y")', [2015, 'x', 5], 'strftime/1 requires parsed datetime inputs');
  fails('strftime("%Y")', [null], 'strftime/1 requires parsed datetime inputs');
  fails('todate', 'x', 'strftime/1 requires parsed datetime inputs');
  fails('todate', null, 'strftime/1 requires parsed datetime inputs');
  fails('strftime(123)', 0, 'strftime/1 requires a string format');
  fails('strftime([])', 0, 'strftime/1 requires a string format');
  fails('strftime(null)', 0, 'strftime/1 requires a string format');
  // A number is converted before the format is checked; an array after it.
  fails('strftime(123)', 1e30, 'error converting number of seconds since epoch to datetime');
  fails('strftime(123)', [Number.NaN, 0, 1], 'strftime/1 requires a string format');
  fails('strftime(123)', ['a', 1, 2, 3, 4, 5, 6, 7], 'strftime/1 requires a string format');
  fails('strftime(123)', [2015, 'x', 5], 'strftime/1 requires a string format');
  fails('strftime([])', 'x', 'strftime/1 requires parsed datetime inputs');
  fails('strftime(123)', 'x', 'strftime/1 requires parsed datetime inputs');
  fails('strftime(123)', [1, 2], 'strftime/1 requires a string format');
  // The number range error is gmtime's.
  fails('strftime("%Y")', 1e30, 'error converting number of seconds since epoch to datetime');
  fails('strftime("%Y")', 1e17, 'error converting number of seconds since epoch to datetime');
  fails('strftime("%Y")', 9.223372036854776e18, 'error converting number of seconds since epoch to datetime');
  fails('todate', 1e30, 'error converting number of seconds since epoch to datetime');
});

test('strftime errors through try/catch, as the public examples show', () => {
  assert.deepEqual(run('try strftime("%Y-%m-%dT%H:%M:%SZ") catch .', ['a', 1, 2, 3, 4, 5, 6, 7]),
    ['strftime/1 requires parsed datetime inputs']);
  assert.deepEqual(run('try ["OK", strftime([])] catch ["KO", .]', 0), [['KO', 'strftime/1 requires a string format']]);
});

test('strftime output cap', () => {
  assert.equal(run('strftime("%Y")', 0)[0], '1970');
  fails('strftime("%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y%Y")', 0,
    'strftime/1: unknown system failure');
});
