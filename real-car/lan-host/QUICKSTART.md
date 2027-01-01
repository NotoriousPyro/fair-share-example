# Real Car: play together

Up to 4 players, on computers or phones. One computer runs a small host
program; the others only need a web browser. Everybody must be on the same
home network (Wi-Fi or cable). Nothing goes over the internet.

There are two separate roles, and they can be different people:

- **The server computer** runs the host program (the EXE). It serves the game
  page and keeps the list of games. It does not have to play.
- **The game host** is whoever clicks **Host a game** in their browser. Any
  player on the network can be the game host, on any computer or phone.

For example: a laptop in the hall runs the EXE and is left alone (keep it
awake: a closed lid puts most laptops to sleep, which ends the game); a phone
on the sofa opens the address and hosts the room; two more phones join it.

## 1. Start the host program (one computer)

Pick the file for that computer:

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

Its window first asks what to do: **press Enter** for the games described here.
(Choose **2, Dedicated Server**, for one town that up to 64 players walk
around together with nobody hosting: [README](README.md#dedicated-server).)

It then shows an address like `http://192.168.1.20:8750/`. The number after the
last colon (`8750` here) is the **port**; the whole address, port included,
is what everybody types. **Leave the window open** while you play.

## 2. Open the game (everybody)

Type the same address into the web browser on every device, on the server
computer too if it plays. No app needed.

- Easiest to type: the name the host window shows, usually
  `http://realcar.local:8750/`
- If that does not open, type the number address from the host window,
  port and all (such as `http://192.168.1.20:8750/`).
- If the window shows another number after the last colon (such as `8751`),
  use that one — everybody must use the same address with the same port.

## 3. Get together

On every device the steps are the same:

1. Choose **Multiplayer** (on the main menu, or in **Pause** while driving —
   on a phone: **More** first). A panel opens with two choices: **LAN** and
   **QR code**. Pick **LAN** for same-network play without codes. (The
   **QR code** choice is the separate way to play when you cannot use the
   network: it swaps an invite and a reply by camera or by copying them.)
2. The LAN panel shows a **Your name** field, a list of games on the
   network, and a **Host a game** button. If the host program is not found
   yet, it says so and offers **Try again** — press it once the server
   computer's window is open; there is no need to quit or reload the page.
3. **One player hosts:** type a name, then press **Host a game**. Their game
   appears in everybody's list.
4. **Friends join:** find the host's name in the list and press **Join**
   next to it. The panel says *Waiting for … to let you in…*.
5. **The host lets them in:** in their own LAN panel, each friend appears
   with **Let in** and **No** buttons. Press **Let in**. (While driving,
   open **Pause**, then **Multiplayer**, then **LAN** to see who is waiting.)
6. **Everybody:** press **Close**, then **Resume** if the pause menu shows,
   and drive.

If a join fails, the panel says *Could not connect. Ask again.* — press
**Join** again; there is no need to quit. **Refresh** renews the list of
games, and **Try again** looks for the host program once more.

## Leaving

- A friend can leave with **Leave game**; the others keep playing. To come
  back, join again and be let in.
- When the game host ends the game or closes the page, it ends for everyone.
  The server computer keeping its window open does not end anybody's game.

## If it does not work

- **The address does not open:** check that the device is on the same Wi-Fi,
  not on mobile data or a guest network. Check that the host window is still
  open and the firewall allows it. Check the port: the number after the last
  colon in the address must be the one the host window shows.
- **The LAN panel says the host computer does not answer:** its window may
  have closed, or the page was opened from a plain web server instead of the
  host program's address. Open the address the host window shows, then press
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
