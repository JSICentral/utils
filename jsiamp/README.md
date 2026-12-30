# JSIAmp

A music player for your old Amiga tunes, inspired by [AmigaAMP](https://www.amigaamp.de/).

**[Open it here](https://jsicentral.github.io/utils/jsiamp/)**, then open a folder or drop your files onto the page. Your files stay on your computer.

## What it does

- **Player:** mods (ProTracker, MED, XM, S3M, IT and more), wavs, mp3s and Amiga IFF samples. It finds mods inside LHA and zip archives, so there's no need to unpack them. It has playlists, a spectrum display, an equaliser and a tracker view that scrolls with the tune.
- **Playlists:** put tunes in order, then save, load or delete lists. They're kept in your browser with a copy of each tune. Save as a file makes a zip, with a normal `.m3u` inside, to share or move to another computer.
- **JSI Radio:** pick a station and it plays an endless mix, fetched one tune at a time from the archives. It shows where each tune came from and can add it to a playlist. By our estimate there are over 300,000 tunes across the archives, counting ones that are in more than one.
- **Files:** shows what's inside zips, disk images, Workbench `.info` icons, WHDLoad slaves and text files. It unpacks LHA archives too.
- **Extract samples:** saves the samples from MOD, S3M, XM and IT tunes as WAVs, in a zip.
- **Export to MP3:** turns a mod into an MP3.
- **Web:** links to eight mod archives. Drag a tune's download link from one of those sites onto JSIAmp, or paste it, and it plays. Surprise me picks a random one.
- **About:** version, crew, keys and formats.

Volume and other settings are remembered in your own browser.

Keys: Z previous, X play, C pause, V stop, B next, K add to a playlist, S shuffle.

## The files

- `app.js`: the player and playlist.
- `engine.js`, `worker.js`: play modules.
- `files.js`, `decode.js`: the Files screen and the Amiga file formats.
- `lha.js`: unpacks LHA archives (`-lh0-`, `-lh1-` and `-lh4-` to `-lh7-`). It works on its own, so help yourself.
- `samples.js`, `trackers.js`: extract samples.
- `mp3worker.js`: makes MP3s.
- `web.js`: the Web screen.
- `radio.js`: JSI Radio and its stations.
- `dj.js` and `dj/`: the JSI DJ photos, radio logos and banter. The photos and logos are not covered by the MIT licence, so please don't reuse them.
- `sources.js`: where Radio and Surprise me find tunes.
- `lists.js`: saved playlists.
- `formats.js`: works out what a file is, and converts IFF samples.
- `tune.js`: builds the little test mod that's in the playlist when you start.

There's nothing to build. To run your own copy, put the folder on any web server.

## The mod archives

JSI Radio and the Web screen only exist because of the people who have saved this music for years. Please visit them, and support them if you can.

- [The Mod Archive](https://modarchive.org/)
- [Amiga Music Preservation](https://amp.dascene.net/) (AMP)
- [Modland](https://modland.com/), run by Coma (Daniel Johansson)
- The [Internet Archive](https://archive.org/), for the [Mods Anthology](https://archive.org/details/cdrom-amiga-mods-anthology-1) CDs, put together by Gryzor, and the [hardcore tracker collection](https://archive.org/details/trackerhcfiles)
- [Aminet](https://aminet.net/), started by Urban Müller and fellow students. Our tunes come from the [Aminet Set](https://archive.org/search?query=aminet%20set) CDs, 1995 to 2000, at the Internet Archive
- Also linked: [scene.org](https://files.scene.org/), [ExoticA](https://www.exotica.org.uk/) and [modules.pl](https://www.modules.pl/)

None of them are connected with JSI. The tunes belong to the people who wrote them. Radio fetches one tune at a time, with a pause between, to go easy on their servers.

## Third-party bits

The full licences are in [lib/LICENSES.txt](lib/LICENSES.txt).

- [chiptune3](https://github.com/DrSnuggles/chiptune) (MIT), with [libopenmpt](https://lib.openmpt.org/) (BSD): plays the modules.
- [wasm-media-encoders](https://github.com/arseneyr/wasm-media-encoders) (MIT), with the [LAME](https://lame.sourceforge.io/) MP3 encoder ([LGPL 2](lib/LGPL-2.txt)).
- [Workbench](https://github.com/jenskutilek/homecomputer-fonts) font (SIL Open Font Licence).

## Credits

JSI: Spen, Jam, Creavy, Ty and Clawed.
