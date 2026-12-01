# Pentagon Island v1.0.0.7 — Cross-Platform Multiplayer Preview

Retro multiplayer strategy game. Windows, macOS and Linux desktop clients share the same FastAPI game and WebSocket protocol.

## Play

- Offline / AI: starts a private loopback game server.
- Local Wi-Fi: choose Host on Wi-Fi, share the displayed HTTP address and create a room. Other players choose Join Wi-Fi host, enter that address, then enter the exact six-character room code. Allow the host app through the private-network firewall. Guest Wi-Fi isolation or VPNs can prevent access. No internet service required.
- Worldwide: all players connect to the same HTTPS game server, then create/join using the exact uppercase room code. No port forwarding on player computers. A public server must be deployed first; this archive does not include a live hosted service. Restart the desktop app to switch modes.

## Deploy the worldwide server

Deploy the included Dockerfile to a public container host supporting HTTPS and WebSocket upgrades. Use one always-on instance, one worker, and disable autoscaling; rooms are in memory. The container listens on PORT (default 8000). Configure TLS at the hosting provider. For local development: `docker build -t pentagon-island .` then `docker run --rm -p 8000:8000 pentagon-island`.

Set `templates/online-server.txt` to the deployed HTTPS origin before building desktop packages. This pre-fills the worldwide server address for everyone; after connecting, only the room code is needed. Alternatively enter the HTTPS address manually. Do not expose the LAN host directly to the internet. Public hosting needs abuse controls, monitoring and capacity testing before general release; room codes are not strong authentication. Do not share private information in rooms.

## Build and install

GitHub Actions: run **Build Pentagon Island v1.0.0.7 Installer** and **Build Pentagon Island macOS and Linux**. Download artifacts from successful runs. Windows: setup EXE. macOS: architecture-specific DMG containing a desktop app (unsigned; signing/notarization needed for smooth distribution). Linux: extract tar.gz and launch PentagonIsland/PentagonIsland; keep its accompanying files. Linux requires compatible system graphics libraries and desktop session. Builds are configured but not verified on the target operating systems. Publish tested files to GitHub Releases.

## Development

Python 3.12 recommended. Create a virtual environment, install `requirements-desktop.txt`, and run `python -m desktop.launcher`. On Linux also install `pywebview[qt]` and required system Qt graphics libraries. Browser-only server: `python -m uvicorn app.main:app --host 127.0.0.1 --port 8000`.

## Testing

1. Offline: create a room, add AI, start a match.
2. LAN: host on one computer, join from another on the same Wi-Fi using the displayed address and code. Test firewall and wrong-code rejection.
3. Internet: deploy public server, connect two computers on different networks, create/join with matching code and verify turns, trading and WebSocket updates.
4. Test all OS packages on clean machines. No compiled packages are included in this source archive.

Room state is lost on server restart. The public server is authoritative; local hosting ends when the host closes the app. Native desktop ports use platform webviews rather than a rewritten Swift/GTK game engine.

## v1.0.0.7 test build
Desktop starts at the original title screen. Create a room, then enable LAN in lobby settings and share the displayed address and code. The desktop listens on the network but rejects remote room access until LAN is enabled. Allow the app through the private-network firewall if necessary. For worldwide play deploy this version of the included Dockerfile on a public HTTPS host (WebSockets enabled, one worker), then put its HTTPS origin in `templates/online-server.txt` before packaging, or set `PENTAGON_ONLINE_URL` before launching the desktop. Both clients must use the same server. Switching to worldwide creates a new room and code; remove AI and other players first. No public endpoint is included. Restart the desktop to return to local hosting after navigating to a remote server. Native installers require platform builds. 

See [WORLDWIDE.md](WORLDWIDE.md) for the v1.0.0.7 room-code directory and automatic tunnel setup. The older central-server configuration is superseded for desktop worldwide play.

## License and privacy

Original project source code is licensed under the [MIT License](LICENSE). Third-party artwork, libraries and binaries remain subject to their respective licenses. No rights to third-party material are granted by the project's MIT license.

See the [Privacy Policy](PRIVACY.md).

## Code signing

Pentagon Island is applying for free Windows code signing through the [SignPath Foundation](https://signpath.org/). Approval has not yet been granted; current releases may be unsigned. See the [Code Signing Policy](CODE_SIGNING.md).

Official downloads: https://github.com/nickjon11/Pentagon-Island.exe/releases
