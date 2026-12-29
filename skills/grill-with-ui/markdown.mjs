// Minimal single-pass O(n) inline markdown renderer for grill-with-ui.
// Zero dependencies, no build step. Escape first, memoize failed delimiter
// lookups for linear worst-case runtime, never rewrite link hrefs.

// -- markdown:start --
export function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}

export function isSafeUrl(url) {
  if (typeof url !== "string" || !url) return false;
  if (/[\x00-\x1f\x7f]/.test(url)) return false;
  return /^https?:\/\/[^/?#@\\\s"'<>]+(?:[/?#][^\s"'<>\\]*)?$/.test(url);
}

function isWs(ch) {
  return ch === "" || /\s/.test(ch);
}

export function md(text) {
  var s = String(text == null ? "" : text);
  var len = s.length;
  var noBacktick = false;
  var noCloseBracket = false;
  var noCloseParen = false;
  var noStar = false;
  var noDoubleStar = false;

  function findBacktick(from) {
    if (noBacktick) return -1;
    var i = s.indexOf("`", from);
    if (i === -1) noBacktick = true;
    return i;
  }

  function findCloseBracket(from) {
    if (noCloseBracket) return -1;
    var i = s.indexOf("]", from);
    if (i === -1) noCloseBracket = true;
    return i;
  }

  function findCloseParen(from) {
    if (noCloseParen) return -1;
    var i = s.indexOf(")", from);
    if (i === -1) noCloseParen = true;
    return i;
  }

  function findCloseStar(from, marker) {
    if (marker === "**" ? noDoubleStar : noStar) return -1;
    var pos = from;
    while (pos < len) {
      var idx = s.indexOf(marker, pos);
      if (idx === -1) {
        if (marker === "**") noDoubleStar = true;
        else noStar = true;
        return -1;
      }
      if (marker === "*" && s[idx + 1] === "*") {
        pos = idx + 2;
        continue;
      }
      if (idx > from && !isWs(s[idx - 1])) return idx;
      pos = idx + 1;
    }
    if (marker === "**") noDoubleStar = true;
    else noStar = true;
    return -1;
  }

  function parseRange(start, end, allowLinks) {
    var out = "";
    var i = start;
    var noDoubleStarLocal = false;
    var noSingleStarLocal = false;
    var noBacktickLocal = false;

    while (i < end) {
      var ch = s[i];

      if (ch === "`" && !noBacktick && !noBacktickLocal) {
        var nl = s.indexOf("\n", i + 1);
        var limit = nl !== -1 && nl < end ? nl : end;
        var closeTick = findBacktick(i + 1);
        if (closeTick !== -1 && closeTick < limit) {
          out += "<code>" + esc(s.slice(i + 1, closeTick)) + "</code>";
          i = closeTick + 1;
          continue;
        }
        if (closeTick === -1) noBacktickLocal = true;
        out += esc(ch);
        i += 1;
        continue;
      }

      if (allowLinks && ch === "[" && !noCloseBracket && !noCloseParen) {
        var rb = findCloseBracket(i + 1);
        if (rb !== -1 && rb < end && s[rb + 1] === "(") {
          var rp = findCloseParen(rb + 2);
          if (rp !== -1 && rp < end) {
            var rawUrl = s.slice(rb + 2, rp);
            if (isSafeUrl(rawUrl)) {
              out += '<a href="' + esc(rawUrl) + '" target="_blank" rel="noopener noreferrer">' + parseRange(i + 1, rb, false) + "</a>";
              i = rp + 1;
              continue;
            }
          }
        }
        out += esc(ch);
        i += 1;
        continue;
      }

      if (ch === "*" && s[i + 1] === "*" && i + 2 < end && !isWs(s[i + 2]) && !noDoubleStar && !noDoubleStarLocal) {
        var closeD = findCloseStar(i + 2, "**");
        if (closeD !== -1 && closeD + 1 < end && closeD > i + 2) {
          out += "<strong>" + parseRange(i + 2, closeD, allowLinks) + "</strong>";
          i = closeD + 2;
          continue;
        }
        if (closeD === -1) noDoubleStarLocal = true;
        out += esc("**");
        i += 2;
        continue;
      }

      if (ch === "*" && s[i + 1] !== "*" && i + 1 < end && !isWs(s[i + 1]) && !noStar && !noSingleStarLocal) {
        var closeS = findCloseStar(i + 1, "*");
        if (closeS !== -1 && closeS < end && closeS > i + 1) {
          out += "<em>" + parseRange(i + 1, closeS, allowLinks) + "</em>";
          i = closeS + 1;
          continue;
        }
        if (closeS === -1) noSingleStarLocal = true;
        out += esc(ch);
        i += 1;
        continue;
      }

      out += esc(ch);
      i += 1;
    }
    return out;
  }

  return parseRange(0, len, true);
}
// -- markdown:end --
