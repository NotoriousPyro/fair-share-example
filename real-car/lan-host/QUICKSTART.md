# Real Car: play together

One computer runs a small **host program**; everybody else only needs a web
browser, on a computer or a phone. Everybody must be on the same home network
(Wi-Fi or cable). Nothing goes over the internet.

The host program offers two ways to play, and you pick one when it starts:

- **Play together** (press Enter): up to 4 players. One of them is the
  **game host**: whoever presses **Host a game** in their browser, on any
  computer or phone.
- **Dedicated Server** (choose 2): the program itself runs one town for up to
  32 players (64 if you ask for it). There is no game host.

The computer running the host program does not have to play. Keep it awake: a
closed lid puts most laptops to sleep, which ends the game.

## 1. Start the host program (one computer)

Unzip the download on that computer. The zip holds the program for one kind of
computer:

| Computer | File |
|---|---|
| Windows | `real-car-host-win-x64.exe` |
| Mac with an Apple chip (M1 or newer) | `real-car-host-darwin-arm64` |
| Mac with an Intel chip | `real-car-host-darwin-x64` |
| Linux PC | `real-car-host-linux-x64` |
| Linux on ARM, such as a Raspberry Pi 4 or 5 (64-bit) | `real-car-host-linux-arm64` |

- **Windows:** double-click it. If Windows warns you: **More info**, then
  **Run anyway**. If the firewall asks, allow **private networks**.
- **Mac and Linux:** open a terminal in the folder with the file and type
  (with your file's name):

      chmod +x real-car-host-darwin-arm64
      ./real-car-host-darwin-arm64

  If a Mac blocks it: **System Settings**, **Privacy & Security**,
  **Open Anyway**.

Its window asks `Choose 1 or 2 [1]:`

- **Play together:** just press **Enter**.
- **Dedicated Server:** type `2` and press Enter. Then answer what it asks;
  Enter keeps what is shown in brackets:
  - **Room name:** what players see.
  - **Player limit:** 32, or any number up to 64.
  - **LAN address:** asked only if the computer has several. Pick the one of
    your home network.
  - **Password to join:** Enter for none. It crosses your network unencrypted,
    so do not reuse one that matters.

It then shows the local address, like `http://192.168.1.20:8750/`. The number
after the last colon (`8750` here) is the **port**; everybody types the whole
address, port included. **Leave the window open** while you play.

## 2. Open the game (everybody)

Type the same address into the web browser on every device, on the host
program's computer too if it plays. No app needed.

- Easiest to type: the name the host window shows, usually
  `http://realcar.local:8750/`
- If that does not open, type the number address from the host window,
  port and all (such as `http://192.168.1.20:8750/`).
- If the window shows another number after the last colon (such as `8751`),
  use that one — everybody must use the same address with the same port.

## 3. Get together

Every player starts like this:

1. Choose **Multiplayer** (on the main menu, or in **Pause** while driving —
   on a phone: **More** first). A panel opens with two choices: **LAN** and
   **QR code**. Pick **LAN** for same-network play without codes. (The
   **QR code** choice is the separate way to play when you cannot use the
   network: it swaps an invite and a reply by camera or by copying them.)
2. Type your name in **Your name**. If the host program is not found yet, the
   panel says so and offers **Try again** — press it once the host program's
   window is open; there is no need to quit or reload the page.

Then go on with the way you chose when the program started.

### Play together

1. **One player hosts:** press **Host a game**. Their game appears in
   everybody's list.
2. **Friends join:** find the host's name in the list and press **Join**
   next to it. The panel says *Waiting for … to let you in…*.
3. **The game host lets them in:** in their own LAN panel, each friend appears
   with **Let in** and **No** buttons. Press **Let in**. (While driving,
   open **Pause**, then **Multiplayer**, then **LAN** to see who is waiting.)
4. **Everybody:** press **Close**, then **Resume** if the pause menu shows,
   and drive.

If a join fails, the panel says *Could not connect. Ask again.* — press
**Join** again; there is no need to quit. **Refresh** renews the list of
games, and **Try again** looks for the host program once more.

### Dedicated Server

1. Each friend finds **City “room name”** in their LAN panel and presses
   **Join the city**, after typing the password if there is one. Nobody has to
   let them in.
2. **Everybody:** press **Close**, then **Resume** if the pause menu shows.

You can walk, drive, fly, ride along, fight and do jobs together.
The town needs about 1.5 GB of free memory on the host program's computer,
and its traffic and people appear some seconds after the first player joins.
In the program's window you can type `players` (who is in), `kick NAME`,
`password WORD` or `password off`, `owner NAME` (lets that player use cheats
and spawning until they leave, and turn vehicle damage off for everybody) and
`owner off`.

## Leaving and stopping

- **Dedicated Server:** a player who closes the page leaves; the town goes on
  for the others, and also when everybody has left. To end it, type `stop` in
  the program's window and press Enter.
- **Play together:** a friend can leave with **Leave game**; the others keep
  playing. To come back, join again and be let in. When the game host ends the
  game or closes the page, it ends for everyone.
- **The host program:** when all have finished, click its window and press
  **Ctrl+C** (on a Mac too), or close the window. This ends every game on it.

## If it does not work

- **The address does not open:** check that the device is on the same Wi-Fi,
  not on mobile data or a guest network. Check that the host window is still
  open and the firewall allows it. Check the port: the number after the last
  colon in the address must be the one the host window shows.
- **The LAN panel says the host computer does not answer:** its window may
  have closed, or the page was opened from somewhere else than the host
  program's address. Open the address the host window shows, then press
  **Try again**.
- **The window shows more than one address**, or one that nobody can open:
  close it and start it again with the address of your home network, for
  example `./real-car-host-linux-x64 --address 192.168.1.20`
  On Windows, open the folder with the file, type `cmd` in the folder's
  address bar, press Enter, then type
  `real-car-host-win-x64.exe --address 192.168.1.20`.
- **"Could not connect":** some guest, school and hotel networks stop devices
  from reaching each other. Use your home network.

Progress is saved in your browser, separately for each address you open.
