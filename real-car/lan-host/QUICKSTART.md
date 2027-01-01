# Real Car: play together

Up to 4 players, on computers or phones. One computer runs a small host
program; the others only need a web browser. Everybody must be on the same
home network (Wi-Fi or cable). Nothing goes over the internet.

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

It then shows an address like `http://192.168.1.20:8750/`. **Leave the window open**
while you play.

## 2. Open the game (everybody)

Type the address into the web browser, on the host computer too. No app and no
QR code needed.

- Easiest to type: the name the host window shows, usually
  `http://realcar.local:8750/`
- If that does not open, type the number address from the host window.
- If the window shows another number after the last colon (such as `8751`),
  use that one.

## 3. Get together

1. **First player:** choose **Multiplayer > LAN**, type your name, then
   **Host a game**.
2. **Friends:** choose **Multiplayer > LAN**, type your name, then **Join** next to
   the first player's name.
3. **First player:** press **Let in**. If you are already driving, open
   **Pause** (on a phone: **More** first), then **Multiplayer > LAN**.
4. **Everybody:** press **Close**, then **Resume** if the pause menu shows, and
   drive.

## Leaving

- A friend can leave with **Leave game**; the others keep playing. To come
  back, join again and be let in.
- When the first player ends the game or closes the page, it ends for everyone.

## If it does not work

- **The address does not open:** check that the phone is on the same Wi-Fi,
  not on mobile data or a guest network. Check that the host window is still
  open and the firewall allows it.
- **The window shows more than one address**, or one that nobody can open:
  close it and start it again with the address of your home network, for
  example `./real-car-host-linux-x64 --address 192.168.1.20`
  On Windows, open the folder with the file, type `cmd` in the folder's
  address bar, press Enter, then type
  `real-car-host-win-x64.exe --address 192.168.1.20`.
- **"Could not connect":** some guest, school and hotel networks stop devices
  from reaching each other. Use your home network.

Progress is saved in your browser, separately for each address you open.
