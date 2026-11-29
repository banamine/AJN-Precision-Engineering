export interface ArchiveMusicTitle {
  title: string;
  artist: string;
  /** Decoded original filename, before display-only cleanup. */
  rawFilename: string;
}

/** Decodes only real %XX runs, so a literal "%" (as in "100% Pure Love") can never make the whole name fail to decode. */
function decodeFilename(value: string): string {
  return value.replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
}

/** "NNN - Title" with no second " - " and a 3-4 digit number without a leading zero is a band name (883, 112, 1991), not a track index.
 *  1-2 digit or zero-padded numbers ("02 - Wonderwall", "053. ...") stay track numbers. */
function isNumericArtist(stem: string): boolean {
  const m = /^(\d{3,4})\s+-\s+(.+)$/.exec(stem);
  return Boolean(m) && m![1][0] !== "0" && !m![2].includes(" - ");
}

/** "(Snow)" -> "Snow": parentheses wrapping the whole artist name are decoration, not part of the name. */
const cleanArtist = (a: string): string => { const t = a.trim(); const m = /^\(([^()]+)\)$/.exec(t); return m ? m[1].trim() : t; };

/** Only real URLs and absolute paths go through the URL parser; a plain filename is used as written, so "#" and "?" survive. */
const URL_LIKE = /^(?:[a-z][a-z0-9+.-]*:)?\/\/|^\//i;

/** "Title (Artist) - 1994" with an optional trailing genre tag in capitals ("SLOW", "CLASSIC POP"). The title part never contains " - ",
 *  so "Artist - Title (Mix) - 1998" is not mistaken for this shape. The last parenthesised group before the year is the artist. */
const TITLE_PAREN_ARTIST_YEAR = /^(?:\d{1,3}[.\-\s]+)?((?:(?!\s-\s).)+?)\s*\(([^()]+)\)\s*-\s*((?:19|20)\d{2})(?:\s+[A-Z][A-Z0-9 ./-]*)?$/;

/** Clean an Archive download path for display only; source IDs and URLs stay untouched. */
export function cleanArchiveMusicFilename(input: string | null | undefined): ArchiveMusicTitle {
  const raw = String(input ?? "").trim();
  if (!raw) return { title: "", artist: "", rawFilename: "" };

  let path = raw;
  if (URL_LIKE.test(raw)) {
    try {
      const url = new URL(raw, "https://archive.invalid");
      path = url.pathname === "/api/archive/proxy"
        ? (url.searchParams.get("path") || url.pathname)
        : url.pathname;
    } catch {
      // Plain filenames and paths are valid inputs too.
    }
  }

  const encodedFilename = path.split(/[\\/]/).filter(Boolean).pop() || path;
  const rawFilename = decodeFilename(encodedFilename);
  let stem = rawFilename
    .replace(/\.[a-z0-9]{1,8}$/i, "")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s*\+{2,}.*$/, "")                     // trailing "+++ SLOW" style tags
    .trim();

  const dws = TITLE_PAREN_ARTIST_YEAR.exec(stem);
  if (dws) return { title: dws[1].trim(), artist: dws[2].trim(), rawFilename };

  // Leading track number: "(01) ", disc-track "1-02 ", or "053. " / "02 - " (only one of these applies).
  if (/^\(\d{1,3}\)\s*/.test(stem)) stem = stem.replace(/^\(\d{1,3}\)\s*/, "");
  else if (/^\d{1,2}-\d{1,3}(?:\s*[.-]\s*|\s+)/.test(stem)) stem = stem.replace(/^\d{1,2}-\d{1,3}(?:\s*[.-]\s*|\s+)/, "");
  else if (isNumericArtist(stem)) { /* "883 - Come mai", "112 - Cupid": the number is the band, not a track index */ }
  else stem = stem.replace(/^\d{1,4}(?:\s*[.-]\s*|\s+)+/, "");
  stem = stem.trim().replace(/\s+/g, " ");

  const bracket = /^\[([^\]]+)\]\s+(.+)$/.exec(stem);
  if (bracket) return { artist: bracket[1].trim(), title: bracket[2].trim(), rawFilename };

  const separator = stem.indexOf(" - ");
  if (separator > 0 && separator < stem.length - 3) {
    return {
      artist: cleanArtist(stem.slice(0, separator)),
      title: stem.slice(separator + 3).trim(),
      rawFilename,
    };
  }

  // Tight hyphen on one side only ("Lasgo- Something", "Abigail -Don' t you"). Hyphens inside words never match.
  const tight = /^(.{1,40}?)(?:\s+-\s*|\s*-\s+)(.+)$/.exec(stem);
  if (tight && tight[1].trim() && tight[2].trim()) return { artist: cleanArtist(tight[1]), title: tight[2].trim(), rawFilename };

  return { title: stem || rawFilename, artist: "", rawFilename };
}
