# Sign in with a security key

A security key is a small device you plug in: the secret part of the key never leaves it, and it signs only when you touch it. Shellhen uses it through the SSH agent, the program that keeps the keys.

> Beta: tested with simulated devices and a real SSH server, not yet with devices on sale. If yours does not work, tell us.

## What you need

- OpenSSH on this computer, 8.4 or later (8.9 on Windows), and 8.2 or later on the server. The one included in macOS cannot create these keys: add a full one, for example with `brew install openssh`.
- An agent that can use these devices. The one included in macOS usually cannot: use the one of a full OpenSSH.

## Create the key

1. Plug in the device, open **SSH keys** and press **Key on a security key…**. If this computer's OpenSSH cannot do it, Shellhen says so right away.
2. Choose a name, and a passphrase if you want to protect the file too. Press **Create**.
3. If the device has a PIN, type it when Shellhen asks. It is the PIN of the device, not the passphrase.
4. When the window says to touch the device, touch it. **Cancel** stops everything and leaves no files.

If the device refuses, try again and choose ECDSA under **Type**. A key that is already there is never overwritten.

Shellhen uses the `ssh-keygen` of this computer. The same from a terminal:

```sh
ssh-keygen -t ed25519-sk
```

## Put it on the server

1. Open a session on the server. If one is already open when you create the key, Shellhen offers to install it right away.
2. In **SSH keys**, next to the new key, press **Install on a server…** and choose the session.

## Give it to the agent

1. Write the command below, with the name of your file.
2. In Shellhen press **New** and create the connection, or change one you have with **Edit…**.
3. Under **Sign-in** choose Agent, then the key. With **Automatic** it is tried with the others.

```sh
ssh-add ~/.ssh/id_ed25519_sk
```

When you connect, Shellhen says when to touch the device. If a PIN is needed while signing in, the agent asks for it, not Shellhen: Shellhen asks for the PIN only when it creates a key.

> Create a second key on another device, or keep another way in: if you lose the only one, you are locked out.
