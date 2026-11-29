// L75-strftime: the builtins strftime(fmt), todate and todateiso8601. Its row is in DESIGN.md "Leaves". Original code,
// written from the behaviour of the jq-1.8.2 binary on Linux (empty environment: the C locale and UTC) and from
// jq's own (MIT) src/builtin.c and src/builtin.jq.
//
//   strftime(fmt)  a number of seconds since the epoch, or a gmtime array, -> a UTC string in the format. The
//                  number is broken down as gmtime does it (truncated toward zero, the same range error), so the
//                  fraction never shows; an array is read as gmtime writes it (a full year, months 0-11), its
//                  missing fields 0 (the year 1900), the year taken as value - 1900 truncated toward zero (so
//                  1890.4 reads as 1891) and the other fields truncated toward zero, a non-number (nan included)
//                  raising `strftime/1 requires parsed datetime inputs`, then normalised (13 months are a year
//                  and a month, day 0 the day before the 1st) before any conversion runs. The format is the C
//                  string up to its first NUL, written with glibc's strftime conversions in the C locale: the
//                  C99 set plus %s, %k, %l, %P, %h, %D, %F, %R, %T, the %E and %O modifiers where glibc takes
//                  them, the -, _, 0, ^ and # flags and a width. %Z writes GMT and %z +0000. An output longer
//                  than length(format) + 99 bytes raises `strftime/1: unknown system failure`. A format that is
//                  no string raises `strftime/1 requires a string format`: a number is converted before the
//                  format is checked, an array after it.
//   todate, todateiso8601  both `strftime("%Y-%m-%dT%H:%M:%SZ")` (jq answers them identically on every input probed).
// Out of scope (DESIGN.md "Time past its subset"): years outside 1000-9999, epochs past ±2^53, array fields past
// int32; the code saturates there, where jq follows C's.
import { JqError } from '../core/errors.js';
import { builtinOf, defineBuiltin } from '../core/registry.js';

const INT_MIN = -2147483648;
const INT_MAX = 2147483647;

const floorDiv = (a, b) => Math.floor(a / b);

// Days from 1970-01-01 to y-m-d (m 0-based, d 1-based), Howard Hinnant's days_from_civil: the March year first.
function daysFromCivil(y, m, d) {
  const yy = m <= 1 ? y - 1 : y;
  const era = floorDiv(yy, 400);
  const yoe = yy - era * 400;
  const mp = m <= 1 ? m + 10 : m - 2;
  const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

// The civil date of `z` days after 1970-01-01, Hinnant's civil_from_days.
function civilFromDays(z) {
  const zz = z + 719468;
  const era = floorDiv(zz, 146097);
  const doe = zz - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 2 : mp - 10;
  return { year: m <= 1 ? y + 1 : y, mon: m, mday: d };
}

/** A double cut to a 32-bit int: saturating at the bounds, toward zero (nan is rejected by the caller). */
const toInt32 = (d) => (d <= INT_MIN ? INT_MIN : d >= INT_MAX ? INT_MAX : Math.trunc(d));

// The broken-down time of `total` seconds since the epoch: civil date, clock, weekday, day of the year.
function breakdown(total) {
  const day = total >= 0n ? total / 86400n : -((86399n - total) / 86400n);
  const clock = Number(total - day * 86400n);
  const days = Number(day);
  const civil = civilFromDays(days);
  return {
    ...civil,
    hour: Math.floor(clock / 3600),
    min: Math.floor((clock % 3600) / 60),
    sec: clock % 60,
    wday: (((days + 4) % 7) + 7) % 7,
    yday: days - daysFromCivil(civil.year, 0, 1),
    total,
  };
}

// The ISO-8601 week of the broken-down time: its Thursday names the week year, week 1 holds January 4th.
function isoWeek(tm) {
  const days = daysFromCivil(tm.year, tm.mon, tm.mday);
  const year = civilFromDays(days + 3 - ((tm.wday + 6) % 7)).year;
  const jan4 = daysFromCivil(year, 0, 4);
  const first = jan4 - ((((jan4 + 4) % 7) + 7) % 7 + 6) % 7;
  return { year, week: Math.floor((days - first) / 7) + 1 };
}

// The broken-down time of a number of seconds: gmtime's, its seconds truncated (the fraction never shows).
function tmOfNumber(input) {
  const parts = builtinOf('gmtime', 0).fn(input);
  return {
    year: parts[0],
    mon: parts[1],
    mday: parts[2],
    hour: parts[3],
    min: parts[4],
    sec: Math.trunc(parts[5]),
    wday: parts[6],
    yday: parts[7],
    total: BigInt(Math.trunc(input)),
  };
}

// The broken-down time of a gmtime array: fields read, missing ones 0 (the year 1900), then normalised. The
// year is taken as value - 1900 truncated toward zero, as L74's mktime takes it, so 1890.4 reads as 1891; the
// other fields are truncated toward zero. The weekday and day of the year it carries are read (a non-number
// there raises) and then ignored, recomputed from the date.
function tmOfArray(input) {
  if (!Array.isArray(input)) throw new JqError('strftime/1 requires parsed datetime inputs');
  const fields = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < Math.min(input.length, 8); i += 1) {
    const value = input[i];
    if (typeof value !== 'number' || Number.isNaN(value)) {
      throw new JqError('strftime/1 requires parsed datetime inputs');
    }
    fields[i] = toInt32(i === 0 ? value - 1900 : value);
  }
  const carry = floorDiv(fields[1], 12);
  const days = daysFromCivil(fields[0] + 1900 + carry, fields[1] - 12 * carry, 1) + fields[2] - 1;
  const total = BigInt(days) * 86400n + BigInt(fields[3]) * 3600n + BigInt(fields[4]) * 60n + BigInt(fields[5]);
  return breakdown(total);
}

function strftimeValue(input, fmt) {
  if (typeof input !== 'number' && !Array.isArray(input)) {
    throw new JqError('strftime/1 requires parsed datetime inputs');
  }
  // A number is converted before the format is checked (jq's gmtime error wins over a bad format); an array
  // is converted after it (a bad format wins over a bad element).
  const tm = typeof input === 'number' ? tmOfNumber(input) : null;
  if (typeof fmt !== 'string') throw new JqError('strftime/1 requires a string format');
  const done = tm === null ? tmOfArray(input) : tm;
  const format = fmt.split('\0', 1)[0];
  const out = formatTm(done, format);
  if (out.length > format.length + 99) throw new JqError('strftime/1: unknown system failure');
  return out;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const mod100 = (n) => ((n % 100) + 100) % 100;
const hour12 = (tm) => (tm.hour % 12 === 0 ? 12 : tm.hour % 12);

// Each conversion: its text before case and padding, its default width, its default pad, whether a zero pad goes
// after a minus sign. %z is listed so the parser knows it, but renderConversion intercepts it (see zOf).
const CONV = {
  Y: [(tm) => String(tm.year), 0, '0', true],
  y: [(tm) => String(mod100(tm.year)), 2, '0', false],
  C: [(tm) => String(Math.floor(tm.year / 100)), 0, '0', true],
  G: [(tm) => String(isoWeek(tm).year), 0, '0', true],
  g: [(tm) => String(mod100(isoWeek(tm).year)), 2, '0', false],
  V: [(tm) => String(isoWeek(tm).week), 2, '0', false],
  m: [(tm) => String(tm.mon + 1), 2, '0', false],
  d: [(tm) => String(tm.mday), 2, '0', false],
  e: [(tm) => String(tm.mday), 2, ' ', false],
  j: [(tm) => String(tm.yday + 1), 3, '0', false],
  H: [(tm) => String(tm.hour), 2, '0', false],
  k: [(tm) => String(tm.hour), 2, ' ', false],
  I: [(tm) => String(hour12(tm)), 2, '0', false],
  l: [(tm) => String(hour12(tm)), 2, ' ', false],
  M: [(tm) => String(tm.min), 2, '0', false],
  S: [(tm) => String(tm.sec), 2, '0', false],
  p: [(tm) => (tm.hour < 12 ? 'AM' : 'PM'), 0, ' ', false],
  P: [(tm) => (tm.hour < 12 ? 'am' : 'pm'), 0, ' ', false],
  A: [(tm) => DAYS[tm.wday], 0, ' ', false],
  a: [(tm) => DAYS_SHORT[tm.wday], 0, ' ', false],
  B: [(tm) => MONTHS[tm.mon], 0, ' ', false],
  b: [(tm) => MONTHS_SHORT[tm.mon], 0, ' ', false],
  h: [(tm) => MONTHS_SHORT[tm.mon], 0, ' ', false],
  U: [(tm) => String(Math.floor((tm.yday - tm.wday + 7) / 7)), 2, '0', false],
  W: [(tm) => String(Math.floor((tm.yday - ((tm.wday + 6) % 7) + 7) / 7)), 2, '0', false],
  u: [(tm) => String(tm.wday === 0 ? 7 : tm.wday), 1, '0', false],
  w: [(tm) => String(tm.wday), 1, '0', false],
  s: [(tm) => tm.total.toString(), 0, ' ', false],
  z: [() => '+0000', 0, ' ', false],
  Z: [() => 'GMT', 0, ' ', false],
  n: [() => '\n', 0, ' ', false],
  t: [() => '\t', 0, ' ', false],
  '%': [() => '%', 0, ' ', false],
  c: [(tm) => formatTm(tm, '%a %b %e %H:%M:%S %Y'), 0, ' ', false],
  x: [(tm) => formatTm(tm, '%m/%d/%y'), 0, ' ', false],
  X: [(tm) => formatTm(tm, '%H:%M:%S'), 0, ' ', false],
  r: [(tm) => formatTm(tm, '%I:%M:%S %p'), 0, ' ', false],
  D: [(tm) => formatTm(tm, '%m/%d/%y'), 0, ' ', false],
  F: [(tm) => formatTm(tm, '%Y-%m-%d'), 0, ' ', false],
  R: [(tm) => formatTm(tm, '%H:%M'), 0, ' ', false],
  T: [(tm) => formatTm(tm, '%H:%M:%S'), 0, ' ', false],
};

// Where glibc takes the %E and %O modifiers, as the binary answers them; anything else after %E or %O is literal.
const E_OK = new Set(['c', 'C', 'x', 'X', 'y', 'Y', 'n', 'p', 'P', 'r', 'R', 's', 't', 'T', 'u', 'z', 'Z', '%']);
const O_OK = new Set(['b', 'B', 'h', 'C', 'd', 'e', 'G', 'g', 'H', 'I', 'j', 'k', 'l', 'm', 'M', 'n', 'p', 'P', 'r', 'R', 's', 'S', 't', 'T', 'u', 'U', 'V', 'w', 'W', 'y', 'z', 'Z', '%']);

// ^ upper-cases a conversion (except %P); # upper-cases the names, lower-cases %p and %Z, leaves the rest alone.
// Where both are given, # wins for a conversion and ^ for a leftover; case is the C locale's, ASCII only.
const asciiUpper = (text) => text.replace(/[a-z]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 32));

function applyCase(text, conv, upcase, swap) {
  if (swap) {
    if (conv === 'a' || conv === 'A' || conv === 'b' || conv === 'B' || conv === 'h') return asciiUpper(text);
    if (conv === 'p' || conv === 'Z') return text.toLowerCase();
    return text;
  }
  if (upcase) return conv === 'P' ? text : asciiUpper(text);
  return text;
}

// Pad `text` to `width` with `pad`: a zero pad goes after a minus sign where `signAware` says so.
function padTo(text, width, pad, signAware) {
  if (text.length >= width) return text;
  const fill = pad.repeat(width - text.length);
  if (signAware && pad === '0' && text.startsWith('-')) return `-${fill}${text.slice(1)}`;
  return `${fill}${text}`;
}

// %z, the offset +0000: glibc pads the digits to the width (four at least, unless - asks for none), then the
// whole to the width plus the digits' width.
function zOf(padFlag, width) {
  const digitsWidth = padFlag === '-' ? width : Math.max(4, width);
  const pad = padFlag === '-' || padFlag === ' ' ? ' ' : '0';
  const out = `+${padTo('0', digitsWidth, pad, false)}`;
  if (width === 0) return out;
  return padTo(out, width + digitsWidth, padFlag === '0' ? '0' : ' ', false);
}

function renderConversion(tm, conv, upcase, swap, padFlag, width) {
  if (conv === 'z') return zOf(padFlag, width);
  const [fn, defWidth, defPad, signAware] = CONV[conv];
  const text = applyCase(fn(tm), conv, upcase, swap);
  // - drops the conversion's default width (an explicit width still space-pads); the other flags keep it.
  if (padFlag === '-') return width === 0 ? text : padTo(text, width, ' ', signAware);
  return padTo(text, Math.max(defWidth, width), padFlag ?? defPad, signAware);
}

// An unknown conversion (or a trailing %): the text glibc leaves, padded to the width (spaces, zeros for a 0
// flag). A ^ upper-cases the leftover's conversion letter; a # does so only for %Eb and %Eh.
function padLiteral(literal, width, padFlag, upcase, swap, modifier, conv) {
  let text = literal;
  if (upcase) text = asciiUpper(text);
  else if (swap && modifier === 'E' && (conv === 'b' || conv === 'h')) {
    text = `${text.slice(0, -1)}${asciiUpper(text.slice(-1))}`;
  }
  if (width === 0 || text.length >= width) return text;
  return `${(padFlag === '0' ? '0' : ' ').repeat(width - text.length)}${text}`;
}

// The %-spec at `i`: flags, width, modifier, conversion; `end` the conversion's index, `next` past it.
// Among -, _ and 0 the last pad flag wins; ^ and # are kept apart (see applyCase, padLiteral).
function parseSpec(format, i) {
  let j = i + 1;
  let padFlag = null;
  let upcase = false;
  let swap = false;
  while (j < format.length && '-_0^#'.includes(format[j])) {
    const flag = format[j];
    if (flag === '-') padFlag = '-';
    else if (flag === '_') padFlag = ' ';
    else if (flag === '0') padFlag = '0';
    else if (flag === '^') upcase = true;
    else if (flag === '#') swap = true;
    j += 1;
  }
  let width = 0;
  while (j < format.length && format[j] >= '0' && format[j] <= '9') {
    width = width * 10 + (format.charCodeAt(j) - 48);
    j += 1;
  }
  let modifier = '';
  if (j < format.length && (format[j] === 'E' || format[j] === 'O')) {
    modifier = format[j];
    j += 1;
  }
  return { padFlag, upcase, swap, width, modifier, conv: format[j], end: j, next: j + 1 };
}

function formatTm(tm, format) {
  let out = '';
  let i = 0;
  while (i < format.length) {
    if (format[i] !== '%') {
      out += format[i];
      i += 1;
      continue;
    }
    const spec = parseSpec(format, i);
    const known = spec.conv !== undefined && CONV[spec.conv] !== undefined;
    const taken = spec.modifier === '' || (spec.modifier === 'E' ? E_OK.has(spec.conv) : O_OK.has(spec.conv));
    if (!known || !taken) {
      const end = spec.conv === undefined ? spec.end : spec.next;
      out += padLiteral(format.slice(i, end), spec.width, spec.padFlag, spec.upcase, spec.swap, spec.modifier, spec.conv);
      i = end;
      continue;
    }
    out += renderConversion(tm, spec.conv, spec.upcase, spec.swap, spec.padFlag, spec.width);
    i = spec.next;
  }
  return out;
}

defineBuiltin({ name: 'strftime', arity: 1, fn: strftimeValue });
defineBuiltin({ name: 'todate', arity: 0, params: [], body: 'strftime("%Y-%m-%dT%H:%M:%SZ")' });
defineBuiltin({ name: 'todateiso8601', arity: 0, params: [], body: 'strftime("%Y-%m-%dT%H:%M:%SZ")' });
