# AUR package: `anticlient-bin`

This folder holds the files for the [AUR](https://aur.archlinux.org/) package. It repackages the `.deb` from each GitHub release, so Arch users don't have to build Rust and Node themselves.

## First-time publish

1. Create an account at https://aur.archlinux.org and add your SSH public key under **My Account**.
2. Clone the (empty) package repository and copy these files in:

   ```bash
   git clone ssh://aur@aur.archlinux.org/anticlient-bin.git aur-anticlient-bin
   cp PKGBUILD .SRCINFO aur-anticlient-bin/
   cd aur-anticlient-bin
   git add PKGBUILD .SRCINFO
   git commit -m "Initial release: 0.1.0"
   git push
   ```

## Updating for a new release

After the release workflow has uploaded the new `.deb`:

1. In `PKGBUILD`, set `pkgver` to the new version and `pkgrel=1`.
2. Update the checksums. On Arch, run `updpkgsums`. Elsewhere, take the `.deb` checksum from the release's `SHA256SUMS.txt` and run `curl -sL https://raw.githubusercontent.com/tantasui/anticlient/vX.Y.Z/LICENSE | sha256sum` for the license.
3. Regenerate `.SRCINFO` with `makepkg --printsrcinfo > .SRCINFO` (or edit the version, URLs and checksums by hand).
4. Commit the changes here, then copy both files to the AUR clone, commit and push.

## Testing without Arch

Check that `.SRCINFO` matches the `PKGBUILD` (prints `.SRCINFO matches`):

```bash
docker run --rm -v "$PWD":/pkg:ro archlinux:latest bash -c '
  useradd -m b && cp -r /pkg /home/b/pkg && chown -R b /home/b/pkg && cd /home/b/pkg
  su b -c "makepkg --printsrcinfo"' | diff - .SRCINFO && echo ".SRCINFO matches"
```

Build the package (downloads the sources and checks their checksums):

```bash
docker run --rm -v "$PWD":/pkg:ro archlinux:latest bash -c '
  pacman -Sy --noconfirm --needed fakeroot >/dev/null
  useradd -m b && cp -r /pkg /home/b/pkg && chown -R b /home/b/pkg && cd /home/b/pkg
  su b -c "makepkg -d --noconfirm"'
```
