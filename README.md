# Chiri Final Boss

A Decentraland SDK7 boss encounter by Impossible Studio. The player throws rocks at a portal monster, charges a throw at crystals, and escapes through the final portal after winning.

## Run locally

Install Node.js, then run:

```bash
npm ci
npm run start
```

To check the scene before publishing:

```bash
npm run build -- --production
```

The world name is configured in `scene.json`. Publishing requires authorization for that world:

```bash
npm run deploy -- --target-content https://worlds-content-server.decentraland.org
```

`src/` contains the game code. `assets/` contains the scene models, images, and audio. Generated builds and local editor caches are excluded from Git.

## License

The game's source code and software documentation are released under the [MIT License](LICENSE), including source files in `assets/`.

Original artwork, 3D models, textures, music, and sound effects are excluded from the MIT License and remain © 2026 Impossible Studio. All rights reserved unless a separate license says otherwise.
