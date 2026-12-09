# TV Guide edge to edge (2026-12-09)
Replace src/App.tsx (built on the 4:45 AM export). One change: the TV Guide page (destination 'tv-guide') joins the full-width pages in the <main> class list: max-w-none and px-2 sm:px-3 instead of max-w-7xl and the wide side padding.
The grid measures its own width (ResizeObserver in EpgGuide), so the time cells and text grow to fill the extra space.
If you applied the parity zip too, they do not overlap (that one touches only src/mainGuide/).
Verify: open Live TV Guide on a wide screen: the grid reaches both edges; on a phone nothing changes noticeably.
