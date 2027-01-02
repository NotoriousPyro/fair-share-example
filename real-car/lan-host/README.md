# Play Real Car together on one network

One computer runs the host program. Everybody on the same Wi-Fi or cable
network opens the address it shows, on a computer or a phone, and picks a game.
No codes, no accounts, and nothing goes over the internet.

The host program only serves the page and lists games; it does not have to
play. Whoever clicks **Host a game** in their browser is the game host, and
that can be a different computer or phone from the one running the program.

## Start it

1. Download the zip for the computer from the
   [play together page](https://notoriouspyro.github.io/toy-apps/real-car/play-together/)
   and unzip it. It holds one program: `real-car-host-win-x64.exe`,
   `real-car-host-darwin-arm64` (newer Macs), `real-car-host-darwin-x64`
   (older Macs), `real-car-host-linux-x64` or `-linux-arm64`. You can also
   build it yourself (below).
2. Start it and leave its window open. On macOS and Linux, from a terminal:
   `chmod +x real-car-host-*` once, then `./real-car-host-...`.
   - Windows may warn about an unknown program: More info, Run anyway.
     When the firewall asks, allow private networks.
   - macOS may block it: System Settings, Privacy & Security, Open Anyway.
3. It asks what to do: press Enter to play together, or choose
   2 for a [Dedicated Server](#dedicated-server).
4. It prints something like `http://192.168.1.20:8750/`. The number after the
   last colon is the port; everybody types the whole address, port included.
   Most devices can also use `http://realcar.local:8750/`; if that does not
   open, use the number.
5. When all have finished, press Ctrl+C in the window, or close it.

## In the game

Everyone chooses **Multiplayer** (main menu, or **Pause** while driving),
then **LAN** in the panel that opens. The panel has a **Your name** field, a
list of games, and **Host a game**. (The same panel's other choice,
**QR code**, swaps an invite and a reply by camera or copying — a separate
way to play when the network cannot be used.)

- One player: type a name, press **Host a game**.
- The others: press **Join** next to that name in their list.
- The host presses **Let in** next to each friend who asks. Up to 4 players.
- If the host program is not found, **Try again** looks once more without
  quitting; **Refresh** renews the game list; a failed join says
  *Could not connect. Ask again.* and **Join** can be pressed again.

Host programs on other computers of the network are listed there too.
See [QUICKSTART.md](QUICKSTART.md) for the step-by-step guide.

## Dedicated server

The program can also run a city by itself, without a browser on that computer.
Opened by double-click or in a terminal, it asks what to do: choose
**2, Dedicated Server**, then a room name, a player limit, the network address
(if the computer has several) and, if you like, a password. To run it
unattended, start it with `--dedicated` and no questions are asked.

Everybody, that computer too if you like, opens the address and
picks **Multiplayer**, then **LAN**, then **Join the city**. Nobody is the host: the city
and its clock go on when all have left, until the program stops. Its name is
that of `--name`; the window shows who joins and leaves. It holds 32 players at once; `--capacity 48`
changes that, up to 64. The next one is told it is full.

While the city runs, type in the program's window: `players` (who is in),
`kick NAME` or `kick NUMBER`, `password WORD` or `password off`, `owner NAME`
to let a player (yourself, say) use cheats and spawning until they leave,
`owner off`, and `stop`. Only this window can do these; nobody gets them by
joining first or by their name. The password crosses your network unencrypted,
so do not reuse one that matters.

In the city you walk, drive, fly, fight and do jobs together, with the same
doors, time of day, weather, damage, traffic, passers-by and police for
everybody, also for one who joins later. A friend can ride along, and a vehicle
left behind stays where it is. The one you let be owner can turn the cheats on
for all in Settings, vehicle damage off among them, and choose the sky. The
program needs about 1.5 GB of free memory for the town's life, which appears
some seconds after the first player joins and waits while nobody is there.
Traffic does not see a car a player drives.

How many it holds: 32 unless you say otherwise, 64 at most. Four players is the
limit of **play together** only, where one browser runs the game.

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
