; IOCTL 4402h returns exactly 77 bytes. The 18-byte configuration
; header stays read-only. IOCTL 4403h saves only the diagnostic tail.
control:
    db 'RB11'
driverSeg:
    dw 0
residentCount:
    dw 0
; One-based logical BIOS COM identifier. Never an I/O address.
uart:
    dw 0
snapCom:
    db 0
snapLpt:
    db 0
dosVersion:
    dw 0
lanOwner:
    db 0
enableLog:
    db 0
; Bit 7 forces BIOS, bits 1..4 hold the speed divisor, bit 0 selects UART.
serialMode:
    db 25
pktInt:
    db 0x60
mutable:
sentBytes:
    dw 0,0
gotBytes:
    dw 0,0
pktSent:
    dw 0
pktGot:
    dw 0
snapID:
    dw 0
modeCount:
    dw 0
txn:
    dw 0
savedIP:
    times 12 db 0
peerIP:
    times 4 db 0
dnsIP:
    times 8 db 0
serverIP:
    times 4 db 0
leaseTime:
    times 4 db 0
hopIP:
    times 4 db 0
autoPeer:
    times 4 db 0
modeIP:
    db 83
controlEnd:
