# Uploads and downloads through your VPN

![The VPN page with a connection file and two switches](../pictures/vpn.webp)

Add the connection file your VPN gives you, for example NordVPN's manual setup. Only this app's transfers go through it. The rest of the computer stays as it is, and no administrator is needed.

1. Get a **WireGuard** file (.conf) or an **OpenVPN** file (.ovpn) from your VPN's website.
2. Open **Through a VPN** and press **Add files**.
3. An OpenVPN file asks for the user name and password for manual setup. Those are not the ones of your normal sign-in.
4. Choose whether uploads, downloads or both go through it.

**When the VPN drops, the transfers wait.** They never go out beside it, and they go on by themselves once it is back.

- The file and the password are kept locked in your account. They are never shown again.
- Lines that would start a program are left out, and the window says which.
- **IKEv2** cannot be used: it is a setting of the whole computer and not of one app.
- It works on Windows and Linux. Phones cannot do it yet.
- Some things do not go through it: signing in to your account, a host in your own network (only when its real address is a private one, such as 192.168.1.5), Radicle, updates of this app, links shared straight from this computer, and what other programs fetch themselves, such as images that Docker downloads and models for Ollama. Your files at Docker Hub do go through it.
