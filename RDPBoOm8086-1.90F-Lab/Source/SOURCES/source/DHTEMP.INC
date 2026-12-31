; Temporary DHCP fields used only while parsing the current packet.
tempMsg:
    db 0
tempMask:
    times 4 db 0
tempRouter:
    times 4 db 0
tempDNS:
    times 8 db 0
tempServer:
    times 4 db 0
tempLease:
    times 4 db 0
tempEnd:
