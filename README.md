# JellyPrime

A minimal, cinematic theme for Jellyfin.

![Home page with a full-width banner](docs/images/home.jpg)

## Before and after

| Standard Jellyfin | JellyPrime |
|---|---|
| ![Standard home page](docs/images/stock-home.jpg) | ![JellyPrime home page](docs/images/home.jpg) |
| ![Standard movie page](docs/images/stock-movie.jpg) | ![JellyPrime movie page](docs/images/movie.jpg) |
| ![Standard library](docs/images/stock-library.jpg) | ![JellyPrime library](docs/images/library.jpg) |

Playback, search, settings and the dashboard all work as before.

## More screens

| Home page rows | Season page |
|---|---|
| ![Home page rows](docs/images/rows.jpg) | ![Season page](docs/images/season.jpg) |

<p align="center"><img src="docs/images/phone.jpg" alt="Home and movie pages on a phone" width="520"></p>

## Install

You need Jellyfin 12. There are three steps: get the files, run the installer at every start, and add one line of CSS. The installer has to run at every start because a Jellyfin update replaces the web client.

### 1. Get the files

In the folder that is mounted as `/config` in your Jellyfin container:

```sh
git clone https://github.com/aielbaz/jellyprime.git
```

### 2. Run the installer at every start

**linuxserver/jellyfin**: add one line to `volumes`, with your own path on the left:

```yaml
services:
  jellyfin:
    image: lscr.io/linuxserver/jellyfin
    volumes:
      - /path/to/config:/config
      - /path/to/config/jellyprime/install.sh:/custom-cont-init.d/jellyprime.sh:ro
```

**jellyfin/jellyfin** (the official image): add an `entrypoint`:

```yaml
services:
  jellyfin:
    image: jellyfin/jellyfin
    entrypoint: ["/bin/sh", "-c", "/config/jellyprime/install.sh; exec /jellyfin/jellyfin"]
```

This needs the container to run as root, which is the default. If you set `user:`, the installer cannot change the web client. It says so in the log, and Jellyfin starts without the theme.

Then recreate the container with `docker compose up -d`. The log should say `[jellyprime] installed in ...`.

**Without Docker**: run `sudo ./install.sh` after each Jellyfin update. If it cannot find the web client, tell it where to look: `sudo JELLYFIN_WEB=/path/to/web ./install.sh`. This way has not been tested yet.

### 3. Turn it on

In Jellyfin, open **Dashboard → Branding**, put this in **Custom CSS code** and save:

```css
@import url("ui/jellyprime.css");
```

Refresh the page. If it still looks the same, refresh with <kbd>Ctrl</kbd>+<kbd>F5</kbd>.

### CSS only

If you cannot run the installer, paste all of [`theme/jellyprime.css`](theme/jellyprime.css) into Custom CSS code instead. You get the look, but not the banner, the balanced logos, the layout for titles without artwork or the Figtree font.

## Update

```sh
cd /path/to/config/jellyprime && git pull
docker restart jellyfin
```

## Uninstall

1. Remove the line from **Custom CSS code**.
2. Remove the volume or `entrypoint` line you added.
3. Recreate the container. This also restores the original web client.

Without Docker, run `sudo ./install.sh uninstall`.

## Customize

Add your changes below the `@import` line in Custom CSS code. For example, a red accent and smaller logos:

```css
@import url("ui/jellyprime.css");

:root {
    --jp-accent: #e5484d;
    --jp-accent-ch: 229 72 77;   /* the same color as numbers */
    --jp-logo: 11rem;            /* size of a square logo */
    --jp-logo-w: 26rem;          /* widest a logo can be */
}
```

All the settings are at the top of [`theme/jellyprime.css`](theme/jellyprime.css).

## Good to know

- Tested with Jellyfin 12.1 in Chromium, Firefox and WebKit (the engine behind Safari), on desktop and phone sizes. The TV layout was only tested in Chromium.
- It changes the web client and the apps that show it. Apps with their own interface, such as the one for Android TV, stay as they are.
- The banner picks random titles you have not watched yet, and prefers ones that have a logo.
- The installer adds one script tag to Jellyfin's `index.html` and three files to its `ui` folder. Nothing is loaded from other sites.

## Credits

- [Figtree](https://github.com/erikdkennedy/figtree) by Erik Kennedy, under the [SIL Open Font License](theme/figtree-LICENSE.txt).
- The previews show [Blender Studio](https://studio.blender.org/films/) open movies, *Pioneer One* and public domain films. Artwork and descriptions come from [TMDB](https://www.themoviedb.org/). This project is not endorsed or certified by TMDB.

## License

[GPL-3.0](LICENSE). Figtree keeps its own license, and the artwork in the previews belongs to its owners.
