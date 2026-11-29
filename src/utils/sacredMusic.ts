/* Russian Orthodox / sacred choral recordings turn up inside unrelated Archive items (a Doja Cat item holding only Tallis Scholars files; a Tallis-named
 * item holding hundreds of Beatport dance tracks). They are recognised by FILE NAME, never by the item's own name (that is the disguise), so they can be
 * filed in their own genre and kept out of every other pool. One shared rule for the genre pools and the Listen deck. */
export const SACRED_GENRE = 'Russian Orthodox & Sacred';
const SACRED_RE = /russian orthodox|orthodox music|tallis scholars|pravoslavn|russkaya|\bmotets?\b|gospodnie|izbavlenie|otche nash|bogoroditsie|kuimi pokhvalienui|chiermniem/i;   // word-level: 'Crystallise' and 'Thomas Tallis' (orchestral) are not it
/** `file` = the path of the file inside its item (never the item id). */
export const isSacredFile = (file: string): boolean => SACRED_RE.test(file);
/** Items whose NAME says one genre but whose files are another (checked from the file list, not the title). */
export const ITEM_GENRE_OVERRIDE: Readonly<Record<string, string>> = { '1a-tallis-scholars-russian-orthodox-music-05-anonymous-medieval-motets-y-vsyu-kr_202504': 'House & Dance' };
