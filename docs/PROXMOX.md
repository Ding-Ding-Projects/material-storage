# Proxmox and SSH in Material Storage

The app has a manager for Proxmox VE and a whole SSH client, both under **Tools**. They share one sign-in for
each server, and nobody has to type a command. This page lists what is there, on which version of the app, how
it was tried, and what is missing.

Material Storage is not made by Proxmox Server Solutions GmbH and has no part of their code or artwork. It talks to
the public way in that every Proxmox server offers, and reads the list of commands from the server itself. Proxmox
is a trademark of its maker.

## How each version reaches a server

| | Windows, Linux | iPhone, Android | Web version |
| --- | --- | --- | --- |
| Proxmox | Straight | Straight, in the same network or through a VPN | Through [a host of your own](OWN-HOST.md), for servers its owner allowed |
| SSH | Straight | Straight | Through the same host, which carries the line and cannot read it |
| Ports opened for other programs | Yes | While the app is open | Only at the far server |
| Keys of an SSH agent, windows of far programs | Yes | No | No |
| A session while the app is not in front | Yes | The phone may end it after a moment. The app notices on the way back and connects again. With **Keep going at the server**, nothing is lost | While the page is open |

**The certificate of a Proxmox server** is usually its own. The app shows its fingerprint, and goes on only after
a yes. It remembers it and stops when it changes. Checking is never switched off. **The key of an SSH server** is
handled the same way, and a signed one is checked too.

**Signing in to Proxmox** takes the password once, to make a key with the rights you pick. The password is then
forgotten. A few things need a full sign-in, because Proxmox takes no key for them: new passwords, the second step,
and a console of the server itself. The app asks for it then.

**What is kept** (keys, passwords you chose to keep, the lists) lies locked in your account like everything else, and
never in a log. A recording of a terminal is off until you switch it on, and is then a locked file.

## Before something is lost

Deleting, erasing, stopping, restoring and changes to the network or the firewall name what they hit and ask first.
Deleting a machine, a pool or a disk wants its number or name typed. Every shell job shows its exact command, with a
copy button, before it runs. Before a settings file is saved, the app shows what changes and keeps a copy at the
server, and gives it back with one press. Values travel quoted, so a name can never turn into a command.

## Proxmox

Version 9.2 of Proxmox offers 716 actions on 481 paths. The pages below hold the everyday ones. **Every command**
makes a form for each of the others from the server's own list, so a newer or older server shows what it can do.

| Part | What is there |
| --- | --- |
| Servers | Several, each with its nodes, live load, warnings and what runs now |
| Virtual machines and containers | Make, start, shut down, restart, pause, sleep, stop, several at once, copy, template, move to another server or storage, delete |
| Screen and console | Picture, text, keys a keyboard here lacks, clipboard |
| Parts and settings | Disks, network cards, passed-through devices, cloud settings, start order, everything else the server lists |
| Snapshots, backups | Make, go back, delete. Backup jobs, restore, restore single files, notes, protection, how many to keep |
| Storage | Add and change every kind, room used, upload, download by link, images, templates |
| Firewall | Rules, groups, address lists and names for the cluster, each server and each machine, and the log |
| Networks | Bridges, bonds and VLANs of a server, and zones, networks, routes and addresses of the cluster |
| People | People, groups, roles, rights, keys, second step, sign-in realms |
| Cluster | Joining, settings, certificates, high availability, copies of machines between servers, pools, shared devices |
| Care | Updates, sources of packages, subscription, disks, Ceph, services, clock, name, notifications, numbers to outside systems |
| Tasks | What runs and what ran, its log, stopping one |

### What Proxmox does only in its shell

81 commands of its programs have no exact twin among those 716 actions. 10 of them the programs only call among
themselves. For 20 the pages above reach the same goal another way. The other 51 have a form here.

These need SSH. **Under the hood** on the page of a server signs in once with the password of its root account, puts a
key of the app there and forgets the password.

<!-- lists: made by ui/test/proxmox-shell.test.ts with WRITE=1 -->

51 commands of Proxmox have no other way in. Each has a form:

| Command | Where |
| --- | --- |
| `qm showcmd` | Machines in trouble: Show how a machine is started |
| `qm wait` | Machines in trouble: Tell me when a machine is off |
| `qm unlock` | Machines in trouble: Unlock a machine |
| `qm disk import` | Machines in trouble: Bring in a disk image |
| `qm disk rescan` | Machines in trouble: Look for lost disks |
| `qm enroll-efi-keys` | Machines in trouble: New Secure Boot certificates for a machine |
| `qm nbdstop` | Machines in trouble: End a stuck copy of a moved machine |
| `qm importovf` | Machines in trouble: Bring in a machine from an OVF or OVA |
| `qm import` | Machines in trouble: Bring in a machine from another system |
| `pct unlock` | Machines in trouble: Unlock a machine |
| `pct exec` | Machines in trouble: Run one command in a container |
| `pct fsck` | Machines in trouble: Check the disk of a container |
| `pct mount` | Machines in trouble: Open the files of a container here |
| `pct unmount` | Machines in trouble: Close the files of a container |
| `pct push` | Machines in trouble: Put a file into a container |
| `pct pull` | Machines in trouble: Take a file out of a container |
| `pct df` | Machines in trouble: How full a container is |
| `pct rescan` | Machines in trouble: Look for lost disks |
| `pct cpusets` | Machines in trouble: Which cores containers use |
| `pct fstrim` | Machines in trouble: Give back what a container no longer uses |
| `pvesm path` | Machines in trouble: Where a disk lies |
| `pvesm extractconfig` | Machines in trouble: Settings inside a backup |
| `pvesm export` | Machines in trouble: Write a disk to a file, to take it elsewhere |
| `pvesm import` | Machines in trouble: Read such a file back |
| `pvecm keygen` | The cluster: New key for the talk between servers |
| `pvecm status` | The cluster: How the cluster is |
| `pvecm nodes` | The cluster: How the cluster is |
| `pvecm expected` | The cluster: Go on with fewer votes |
| `pvecm updatecerts` | The cluster: New certificates and keys between the servers |
| `pvecm ca rotate` | The cluster: New main certificate for the whole cluster |
| `pvecm qdevice setup` | The cluster: Add a tie breaker |
| `pvecm qdevice remove` | The cluster: Remove the tie breaker |
| `pveceph auth status` | Ceph care: How safe are its keys? |
| `pveceph install` | Ceph care: Install Ceph |
| `pveceph purge` | Ceph care: Remove Ceph from this server |
| `pveceph status` | Ceph care: How Ceph is |
| `pvesr enable` | The cluster: Pause or go on with a copy job |
| `pvesr disable` | The cluster: Pause or go on with a copy job |
| `pvesr run` | The cluster: Copy now, and say how it goes |
| `ha-manager status` | The cluster: What keeps machines up, in detail |
| `ha-manager crm-command stop` | The cluster: Stop a machine that is kept up |
| `ha-manager crm-command node-maintenance enable` | The cluster: Let a server rest |
| `ha-manager crm-command node-maintenance disable` | The cluster: Let a server rest |
| `pve-network-interface-pinning generate` | Network and firewall: Keep the names of network cards |
| `pve-firewall start` | Network and firewall: Start or stop the firewall itself |
| `pve-firewall restart` | Network and firewall: Start or stop the firewall itself |
| `pve-firewall stop` | Network and firewall: Start or stop the firewall itself |
| `pve-firewall compile` | Network and firewall: All rules as the kernel gets them |
| `pve-firewall simulate` | Network and firewall: What would the firewall do? |
| `pve-firewall localnet` | Network and firewall: What counts as your own network? |
| `pve-firewall status` | Network and firewall: Start or stop the firewall itself |

With the work around them there are 314 forms and 33 settings files:

- **Machines in trouble:** Unlock a machine, Look for lost disks, Show how a machine is started, Bring in a disk image, Bring in a machine from an OVF or OVA, Bring in a machine from another system, New Secure Boot certificates for a machine, End a stuck copy of a moved machine, Tell me when a machine is off, End a machine that no longer listens, Why does a container not start?, Check the disk of a container, Open the files of a container here, Close the files of a container, How full a container is, Give back what a container no longer uses, Take a file out of a container, Put a file into a container, Run one command in a container, Which cores containers use, Use a folder of the server in an unprivileged container, Let a container use numbers of the server, Give a machine another number, Take over machines of a dead server, Where a disk lies, Write a disk to a file, to take it elsewhere, Read such a file back, Look at a disk image, Turn a disk image into another kind, Open the files of a virtual machine here, Settings inside a backup, Take the disks out of a backup file, Back up to any folder, Restore from a file in any folder.
- **ZFS:** Check a pool now, Forget old errors, Replace a drive, Give a drive a twin, Take a twin away, Rest a drive, Use it again, Add drives to a pool, Try out adding drives, Remove a drive or group, Make a pool, Open a pool from other drives, Close a pool, to move its drives, Split a mirror into two pools, Tell SSDs what is free, Switch on new abilities, Settings of a pool, Everything about a pool, What was done to a pool, What ZFS noticed, How busy the drives are, Destroy a pool, New folder in a pool, New disk in a pool, Settings of a folder or disk, Back to how the folder above has it, Everything about a folder or disk, Rename or move, Show or hide a folder, Open a locked folder, Lock it again, Change the password of a locked folder, Delete a folder or disk, Take a snapshot, Go back to a snapshot, Delete a snapshot, What changed since a snapshot, Make a working copy of a snapshot, Let a copy stand by itself, Protect a snapshot from deletion, Copy to another pool or server, Where the room went, How much memory ZFS may take, How well the memory helps, Write to me when a drive fails.
- **Disks and LVM:** Erase a disk, New partition table, New partition, Delete a partition, Let the last partition use all room, Make a file system, Check and repair files, Open a disk as a folder, Open a folder of another computer, Close a folder on a disk, Who uses a folder, Take out a USB disk safely, Everything a disk says about itself, Let a disk test itself, How the last tests went, Switch the watching on, Which one is it?, How fast is it?, Erase an SSD the way its maker does, Look for new disks, Give a disk to LVM, New volume group, Add a disk to a group, Take a disk out of a group, Go on without a broken disk, Rename a group, Switch a group on or off, Delete a group, Repair the list of a group, Use the new room of a disk, New volume, New thin pool, Give a volume more room, More room for the notes of a thin pool, Make a volume smaller, Snapshot of a volume, Go back to a snapshot of a volume, Rename a volume, Switch a volume on or off, Repair a thin pool, Speed a volume up with an SSD, Delete a volume, Leave volumes of machines closed at the start, More swap, Less swap, New BTRFS over one or more disks, Check a BTRFS, How a BTRFS is, BTRFS folder or snapshot, Add, replace or remove a BTRFS disk, Spread a BTRFS over its disks again, Look for iSCSI disks at an address, Connect or leave an iSCSI target, Lines to shared storage, Put the lines together again, Fibre Channel cards, NVMe over the network.
- **Starting up:** Always start this kernel, Start the newest kernel again, Keep a kernel on the boot drives, No longer keep a kernel, Install another kernel, Remove a kernel, Write the boot drives again, Look at the boot drives, Make a partition ready for starting up, Let the server start from a partition, No longer start from a partition, Forget drives that are gone, Write the starting program to all of them again, Tell the kernel something more, No longer tell the kernel something, Build the start-up image again, Put GRUB on a drive, Start from this entry first, Delete an entry of the firmware, Install the processor’s own fixes, Which fixes the processor has, Updates for the hardware, Install the hardware updates, Trust my own drivers with Secure Boot, Is Secure Boot on?, Restart the server.
- **Packages and updates:** Look for updates, Install all updates, What would be installed?, Update only this one, Install software, Look for software, About a package, What is new in it?, Install a certain version, Hold a package back, or let it go, Remove software, Tidy up, Mend a broken installation, Were files of a package changed?, Renew the key of Proxmox’s software, Install safety updates by itself, Get software through a proxy, Ready for the next Proxmox?, Point the software at the next version, Jump to the next version, Where software comes from.
- **Services and logs:** Start, stop or restart a service, Start a service with the server, or not, What a service wrote down, How a service is set up, Limit a service, Start a service again when it fails, Undo what was added to a service, What slows the start down, New job by the clock, Delete a job by the clock, The journal of the server, What the kernel noticed, How much the journal may take, Send the journal to another computer, What works hard now, End a program.
- **Network and firewall:** Keep the names of network cards, Is the network file right?, Use the network file now, The network is fine, Switch a card on or off, Everything about a card, Tune a card, Which card is it?, What is at the other end of the cable, Does it answer?, Which way does it go?, What is behind a name?, Is a port open there?, How fast is the line to another server?, Who is in the network?, VLANs on the bridges, Cards that work together, Look at the traffic, Add or delete a way, Let machines out through the server’s address, Lead a port to a machine, What would the firewall do?, All rules as the kernel gets them, What counts as your own network?, Start or stop the firewall itself, The rules in use now, Open connections.
- **Passing hardware through:** Get the server ready, Keep cards free for machines, Give cards back to the server, Free a card now, Put a card into a machine, Save the start-up image of a graphics card, Split a network card for several machines, Which shares a graphics card offers, Let machines run machines, Allow cards without separated signals, Ignore questions the processor cannot answer, Never load a driver.
- **The cluster:** How the cluster is, Go on with fewer votes, New certificates and keys between the servers, New main certificate for the whole cluster, Add a tie breaker, Let this server in at the tie breaker, Remove the tie breaker, Take this server out of its cluster, Clean up after a removed server, New key for the talk between servers, Start the talk between servers anew, How good the line to another server is, Pause or go on with a copy job, Copy now, and say how it goes, What keeps machines up, in detail, Let a server rest, Stop a machine that is kept up.
- **The server itself:** Rename this server, Time zone, How right is the clock?, Ask other clocks, Share equal memory between machines, How soon to use swap, A setting of the kernel, Empty the memory of files, Large pages for machines, Fast or frugal, Close the lid without going to sleep, Turn the screen of the server off, Let another key in, Take a key back, How people may sign in over SSH, New fingerprint for this server, New person of the system, Change a password, Lock a person out, or let them in again, Delete a person of the system, Send mail through a mail account, Send a test mail, Mail that waits, Report for asking for help, Every version, How fast is this server?, What is in this server?, Heat and fans, Test the memory while it runs, Battery behind the server, Save the settings of this server, Who may use the web page.
- **Ceph care:** Install Ceph, Remove Ceph from this server, How Ceph is, How safe are its keys?, Let Ceph rest for a repair, Silence a warning, What happened in a crash, Can this disk be taken out?, Give a disk more or less, Say what kind a disk is, Rule for only one kind of disk, Repair faster or slower, A setting of Ceph, Repair a part that does not match, Free a disk that Ceph used, Bring disks of Ceph back after a new installation, Limit a pool, Let Ceph divide a pool by itself, Disks that lie in a pool, Free a disk a dead server still holds, Empty the bin of a pool, How fast is a pool?, Extra parts of Ceph, Do all parts have the same version?, Finish an upgrade of Ceph, New keys for the parts of Ceph, Keys of Ceph storages that lie elsewhere.
- **Settings files:** `/etc/vzdump.conf`, `/etc/default/pveproxy`, `/etc/default/pve-ha-manager`, `/etc/network/interfaces`, `/etc/pve/corosync.conf`, `/etc/pve/ceph.conf`, `/etc/pve/datacenter.cfg`, `/etc/pve/storage.cfg`, `/etc/pve/virtual-guest/cpu-models.conf`, `/etc/kernel/cmdline`, `/etc/default/grub`, `/etc/modules`, `/etc/hosts`, `/etc/fstab`, `/etc/ssh/sshd_config`, `/etc/smartd.conf`, `/etc/postfix/main.cf`, `/etc/chrony/chrony.conf`, `/etc/lvm/lvm.conf`, `/etc/multipath.conf`, `/etc/iscsi/iscsid.conf`, `/etc/iscsi/initiatorname.iscsi`, `/etc/modprobe.d/zfs.conf`, `/etc/sysctl.d/99-proxmox-own.conf`, `/etc/subuid`, `/etc/subgid`, `/etc/pve/notifications.cfg`, `/etc/pve/jobs.cfg`, `/etc/pve/user.cfg`, `/etc/pve/ha/resources.cfg`, `/etc/pve/replication.cfg`, `/etc/pve/firewall/cluster.fw`, `/etc/default/spiceproxy`.

<!-- end -->

## SSH

| Feature | Windows, Linux | iPhone, Android | Web version |
| --- | --- | --- | --- |
| Terminals in tabs, up to four side by side, search, copy, type in all at once | Yes | Yes | Yes |
| Password, keys, keys with a passphrase, certificates, questions such as a code | Yes | Yes | Yes |
| Make keys (Ed25519, ECDSA, RSA), put one on a server, take it back, export, lock | Yes | Yes | Yes |
| Keys from OpenSSH, PEM and PuTTY files | Yes | Yes | Yes |
| Keys of an SSH agent, also those on a security key | Yes | No | No |
| Let a server use your keys, each use asked | Yes | Yes | Yes |
| Known servers, signed servers, a warning when one changed | Yes | Yes | Yes |
| Through another server, several in a row | Yes | Yes | Yes |
| Through a SOCKS 5 or HTTP proxy | Yes | Yes | Yes |
| A port here that leads there, and a SOCKS proxy here | Yes | While open | No |
| A port there that leads here, and a SOCKS proxy there | Yes | While open | Yes |
| Windows of programs on the server (X11) | Yes, with an X server here | No | No |
| Files: see, search, upload, download, edit, new, rename, move, delete, rights, owner, pack, unpack, as root | Yes | Yes | Yes |
| Straight between locked files and a server | Yes | Yes | Yes |
| Connect again by itself, keep alive, go on with tmux | Yes | Yes | Yes |
| Saved commands, one command on several servers | Yes | Yes | Yes |
| Run something after signing in, settings for the far side, old devices | Yes | Yes | Yes |
| Take over what OpenSSH and PuTTY know | By itself or from files | From files | From files |
| Recording into a locked file | Yes | Yes | Yes |

Not there: signing in with Kerberos, squeezing what goes over the line, a network tunnel (`ssh -w`), a program as the
way to a server (`ProxyCommand`, other than the usual ones for a proxy), and a security key without an agent.

## How it was tried

| What | Against |
| --- | --- |
| Every Proxmox page, in four looks and two sizes | A pretend Proxmox server with the list of commands of a real one |
| Every shell job | The command manuals of Proxmox, a real shell that reads each command, and a pretend server behind a real SSH server |
| 83 jobs for ZFS, LVM, BTRFS and disks | Real programs and a real kernel, on disks made of files, on a machine that is thrown away |
| SSH | A real OpenSSH server, in the app's pages and with the real code of each phone |
| The web version | A real host and a real browser |

**Not tried for real yet:** a real Proxmox VE, and drives you can touch. Before the first use on a server that matters,
try it on one that does not. A disk that something still uses is turned away before anything on it is changed.
