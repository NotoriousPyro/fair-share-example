# Play Real Car together on one network

One computer runs the host program. Everybody on the same Wi-Fi or cable
network opens the address it shows, on a computer or a phone, and picks a game.
No codes, no accounts, and nothing goes over the internet.

## Start it

1. Get the program for the computer: `real-car-host-win-x64.exe`,
   `real-car-host-darwin-arm64` (newer Macs), `real-car-host-darwin-x64`
   (older Macs), `real-car-host-linux-x64` or `-linux-arm64`. They are built by
   the "Build Real Car host" workflow on GitHub, or by you (below).
2. Start it and leave its window open. On macOS and Linux, from a terminal:
   `chmod +x real-car-host-*` once, then `./real-car-host-...`.
   - Windows may warn about an unknown program: More info, Run anyway.
     When the firewall asks, allow private networks.
   - macOS may block it: System Settings, Privacy & Security, Open Anyway.
3. It prints something like `http://192.168.1.20:8750/`. Most devices can also
   use `http://realcar.local:8750/`; if that does not open, use the number.

## In the game

- One player: **Multiplayer > LAN** (or Pause, **Multiplayer > LAN**), type a
  name, **Host a game**.
- The others: the same menu, **Join** next to that name.
- The host presses **Let in**. Up to 4 players.

Host programs on other computers of the network are listed there too.

## Dedicated server

The program can also run a city by itself, without a browser on that computer.
Opened by double-click or in a terminal, it asks what to do: choose
**2, Dedicated Server**, then a room name, a player limit, the network address
(if the computer has several) and, if you like, a password. To run it
unattended, start it with `--dedicated` and no questions are asked. Everybody, that computer too if you like, opens the address and
picks **Multiplayer > LAN**, then **Join the city**. Nobody is the host: the city
and its clock go on when all have left, until the program stops. Its name is
that of `--name`; the window shows who joins and leaves. It holds 32 players at once; `--capacity 48`
changes that, up to 64. The next one is told it is full.

While the city runs, type in the program's window: `players` (who is in),
`kick NAME` or `kick NUMBER`, `password WORD` or `password off`, `owner NAME`
to let a player (yourself, say) use cheats and spawning until they leave,
`owner off`, and `stop`. Only this window can do these; nobody gets them by
joining first or by their name. The password crosses your network unencrypted,
so do not reuse one that matters.

So far the city is for walking together, with doors and the
time of day. It has no traffic or police, and cars, combat and the rest are not
shared yet.

## The game from GitHub Pages

A page from the internet cannot find computers on your network. To play without
codes, open the host program's address instead. The game is inside the program,
and progress is saved separately for each address. **QR code** and
the manual invite and reply codes still work everywhere.

## Options

`--address 192.168.1.20` chooses the network, `--port 8750` the port,
`--name "Kitchen PC"` the name other hosts see, `--no-mdns` turns off
`realcar.local` and the finding of other hosts,
`--dedicated` runs a city (above), `--capacity` sets how many it holds and
`--password WORD` asks players for that word.

## Build it yourself

With Node 22 or newer, in this folder:

    node host.js                  # run without building
    node package.js win-x64       # or no name for all; the result is in dist/
