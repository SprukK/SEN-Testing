# SEN station firmware (signed)

`manifest.json` names the newest signed station firmware. The Test Bench and the POC Console read it for the
one-click **Update firmware** on a board's card (firmware S13 or newer, over Bluetooth).

- Only `-signed.bin` files go here: the app image + a 96-byte ECDSA P-256 signature trailer made by `sign-fw.sh`
  on the owner's Mac. The boards check the signature against the key built into their firmware; the website is
  only the transport.
- Release: copy the new `-signed.bin` in, update `version`, `file`, `bytes` and `sha256` in `manifest.json`.
  Older files may stay for rollback with **From file…**.
