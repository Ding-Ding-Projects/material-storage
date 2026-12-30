# Using it as a drive

> Planned. The designs show how it will look.

## On Windows

The app shows your files under a drive letter. It uses the part of Windows that opens web folders, so there is no driver to install.

That part has two limits. A file can be at most **50 MB** until one setting is raised, and at most **4 GB** after that. The app explains the setting and asks before it changes anything. Larger files open in the app itself, or you export them.

## On Linux

The files appear in a folder, through FUSE. The size of a file is not limited.

## On both

Only programs on your own computer can reach the drive. Files are unlocked as they are read. When you close the drive, nothing unlocked stays behind in it.
