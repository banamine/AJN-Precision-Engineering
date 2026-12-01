Complete overlay: use on top of the 4:01 AM export. Includes door pictures + sounds.
Fix: yellow "players did not become ready" error (door players were created before the song list loaded).
Also removes the separate Barn Doors page; doors live only inside the Music Wall.
Overwrite: src/App.tsx, src/types.ts, src/nav/lastView.ts, src/components/Navigation.tsx, src/music-wall/MusicWallPage.tsx, src/barn-doors/{DoorLeaves.tsx,useDoorStage.ts,engine.ts,engine.test.ts}
DELETE from your project: src/barn-doors/BarnDoorsPage.tsx and src/barn-doors/useBarnDoors.ts
