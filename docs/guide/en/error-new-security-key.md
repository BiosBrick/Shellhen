# The key is not created on the security key

Shellhen asks the `ssh-keygen` of this computer to create the key, and `ssh-keygen` talks to the device. One of the two said no.

## What to do

1. Check that the device is plugged in, then try again and touch it when it blinks.
2. If the device does not support this type of key, choose the other one under **Type**.
3. If the PIN is wrong too many times the device locks itself. Unplug it, plug it back in and look for the right PIN before trying again.

## If this computer's OpenSSH cannot do it

The one included in macOS cannot talk to these devices. With [Homebrew](https://brew.sh) you can add a full one, and Shellhen finds it by itself:

```sh
brew install openssh
```

On Linux you need OpenSSH 8.4 or later, with its `ssh-sk-helper` program, which some distributions ship as a separate package. On Windows you need 8.9 or later.

> When something goes wrong no half-made file is left, and the keys you already have are not touched.

All the steps: [Sign in with a security key](security-key.md).
