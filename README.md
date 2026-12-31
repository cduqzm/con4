# con4

A connect 4 solver in the browser. It shows the score of every move and the best column, and can follow a real board on a video call.

[![Download con4](https://img.shields.io/badge/Download-con4.zip-2ea44f?style=for-the-badge&logo=github)](https://github.com/cduqzm/con4/releases/latest/download/con4.zip)

## Install

1. Click **Download** above and unzip the file.
2. Double-click `start.bat` in the unzipped `con4` folder (or open `index.html`).

## Use

1. Click `red starts` to switch which colour starts.
2. Click a column or press `1`–`7` to play, `Backspace` to undo. Paste a move string like `4453` in the moves box.
3. To follow a real board, click `watch live` in Chrome, Edge or Brave and pick the window with the video. A blue board is found by itself, and every disc copies over. Or click `use webcam` to point your own webcam at the board. If the board isn't found, click `set corners`, then the centre of the four corner holes.

Positive scores mean the player to move wins (higher = sooner), negative means they lose, 0 is a draw. Everything runs in your browser, no video leaves your computer.

## Credits

Solver ported from [Pascal Pons' connect4 solver](https://github.com/PascalPons/connect4). The opening book in `book.js` is his `7x6_small.book`. con4 is under the same license, AGPL-3.0.
