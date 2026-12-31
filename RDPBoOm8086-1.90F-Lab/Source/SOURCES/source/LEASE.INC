; Small DHCP profile. Relative intervals use the resident BIOS clock.
; 1.90B keeps a valid address while renewing on the same LAN. Failed
; renewal never extends the original lease or stops a serial viewer.
leaseTick:
    dw 0,0
leaseLimit:
    dw 0,0
%ifdef APP190
; 0 inactive, 1 bound, 2 unicast due, 3 waiting, 4 rebind due, 5 waiting.
; leaseState remains 6 throughout. The current address expires at
; leaseLimit regardless of errors, missing ACKs or dropped transmissions.
leasePhase:
    db 0
leaseNext:
    dw 0,0
leaseSent:
    dw 0,0
leaseServerMAC:
    times 6 db 0
%endif
%ifdef FULL170
; dhXid follows the immutable transmit header.
%else
dhXid:
    dw 0,0
%endif
requestTLV:
    db 50,4
dhRequested:
    times 4 db 0
    db 54,4
dhChosen:
    times 4 db 0
    db 255
dhBase:
    db 255,255,255,255,255,255
    times 6 db 0
    db 8,0,0x45,0,1,72,0,0,0,0,64,17,0,0
    db 0,0,0,0,255,255,255,255
    db 0,68,0,67,1,52,0,0,1,1,6,0
%ifdef FULL170
dhXid:
    dw 0,0
dhCookie:
%else
dhCookie:
%endif
    db 99,130,83,99,53,1,1,55,4,1,3,6,51,255

%ifdef POLL170
; CF means that the address is still usable. Read-only for the IRQ
; fallback. Only the normal foreground service may restart DHCP.
ltLeaseValid:
    call benchNow
    sub ax, [leaseTick]
    sbb dx, [leaseTick+2]
    cmp dx, [leaseLimit+2]
    jne short ltLeaseEnd
    cmp ax, [leaseLimit]
ltLeaseEnd:
    ret
%endif
leaseClock:
    ; In the bound state, return BL = phase on entry. This lets the
    ; caller distinguish a freshly due renewal from one already deferred.
    cmp byte [leaseState], 1
    je short leaseDone
%ifdef POLL170
    call ltLeaseValid
%ifdef APP190
    jae short leaseExpire
    mov bl, [leasePhase]
    cmp bl, 1
    je short leaseTestNext
    cmp bl, 3
    jne short leaseDone
leaseTestNext:
    cmp dx, [leaseNext+2]
    jb short leaseDone
    ja short leaseIsDue
    cmp ax, [leaseNext]
    jb short leaseDone
leaseIsDue:
    inc byte [leasePhase]
    ret
%else
    jb short leaseDone
%endif
%else
    call benchNow
    sub ax, [leaseTick]
    sbb dx, [leaseTick+2]
    cmp dx, [leaseLimit+2]
    jb short leaseDone
    ja short leaseExpire
    cmp ax, [leaseLimit]
    jb short leaseDone
%endif
leaseExpire:
    mov byte [leaseState], 1
    cmp byte [lanWeb], 0
    je short clearLease
%ifdef NET142
%ifdef APP181
    cmp byte [skLive], 0
    jne short clearLease
%endif
    call tcpForget
%else
    mov byte [tcpState], 0
%endif
%ifdef APP190
leaseRestart:
    ; Also called after a local profile change. Caller owns the scheduler
    ; and has already checked that a LAN session is not active.
    mov byte [leaseState], 1
%endif
clearLease:
%ifdef APP190
    mov byte [leasePhase], 0
%endif
    xor ax, ax
    mov di, lanIP
    stosw
    stosw
    mov di, savedIP
    mov cx, 16
    rep stosw
leaseDone:
    ret
%ifdef APP190
leaseRenew:
    cmp byte [leasePhase], 2
    je short leaseUnicast
    cmp byte [leasePhase], 4
    jne short leaseDone
    jmp short leaseTxBound
leaseUnicast:
    ; T2 = 7/8 of the conservative address lifetime.
    mov ax, [leaseLimit]
    mov dx, [leaseLimit+2]
    mov [leaseNext], ax
    mov [leaseNext+2], dx
    mov cl, 3
leaseEighth:
    shr dx, 1
    rcr ax, 1
    dec cl
    jne short leaseEighth
    sub [leaseNext], ax
    sbb [leaseNext+2], dx
leaseTxBound:
    inc byte [leasePhase]
    call benchNow
    mov [leaseSent], ax
    mov [leaseSent+2], dx
    call leaseID
    jmp short leaseBuild
leaseID:
    xor ax, [lanMAC+4]
    xor dx, [lanMAC+2]
    mov [dhXid], ax
    mov [dhXid+2], dx
    ret
%endif
leaseStart:
    call benchNow
%ifdef APP190
    call leaseID
%else
    xor ax, [lanMAC+4]
    xor dx, [lanMAC+2]
    mov [dhXid], ax
    mov [dhXid+2], dx
%endif
%ifdef FULL170
    inc byte [leaseState]
%else
    mov byte [leaseState], 2
%endif
leaseTx:
    call benchNow
    mov [leaseTick], ax
    mov [leaseTick+2], dx
    mov word [leaseLimit], 91
%ifdef APP190
    mov [leaseSent], ax
    mov [leaseSent+2], dx
    mov word [leaseLimit+2], 0
leaseBuild:
%else
%ifdef FULL155
    ; The buffer clear below also zeros the high word.
%else
    mov word [leaseLimit+2], 0
%endif
%endif
    mov di, lanBuf
    mov si, dhBase
%ifdef FULL155
%ifdef FULL170
    mov cx, 25
    rep movsw
%else
    mov cx, 23
    rep movsw
    mov si, dhXid
    movsw
    movsw
%endif
    xor ax, ax
%ifdef APP190
%else
    mov [leaseLimit+2], ax
%endif
    mov cl, 146
%else
    mov cx, 23
    rep movsw
    mov si, dhXid
    movsw
    movsw
    xor ax, ax
    mov cx, 146
%endif
    rep stosw
    mov byte [lanBuf+52], 128
    mov si, lanMAC
    mov di, lanBuf+6
    movsw
    movsw
    movsw
    mov si, lanMAC
    mov di, lanBuf+70
    movsw
    movsw
    movsw
    mov di, lanBuf+278
%ifdef FULL155
    mov cl, 7
    mov si, dhCookie
%else
    mov cx, 7
    mov si, dhCookie
%endif
    rep movsw
%ifdef APP190
    cmp byte [leaseState], 6
    jne short leaseSelecting
    ; Reuse the request template but omit options 50 and 54. Set both
    ; ciaddr and IPv4 source. Preserve the broadcast destination for T2.
    mov byte [lanBuf+284], 3
    mov byte [lanBuf+52], 0
    mov si, lanIP
    mov di, lanBuf+54
    movsw
    movsw
    mov si, lanIP
    mov di, lanBuf+26
    movsw
    movsw
    cmp byte [leasePhase], 3
    jne short leaseSend
    mov si, dhChosen
    movsw
    movsw
    mov si, leaseServerMAC
    mov di, lanBuf
    mov cl, 3
    rep movsw
    jmp short leaseSend
leaseSelecting:
%endif
    cmp byte [leaseState], 5
    jne short leaseSend
    mov byte [lanBuf+284], 3
    dec di
%ifdef FULL155
    mov si, requestTLV
    mov cl, 13
%else
    mov si, requestTLV
    mov cx, 13
%endif
    rep movsb
leaseSend:
    call lanHeaderSum
    mov [lanBuf+24], ax
    mov cx, 342
    jmp near lanSend
leaseRet:
    ret

; processFrame already checked the local or broadcast MAC. dhEnvelope
; checks the length and Ethernet type before reading any BOOTP fields.
leasePacket:
%ifdef FULL170
    mov al, [leaseState]
%ifdef APP190
    cmp al, 6
    jne short leaseCheckingOffer
    cmp byte [leasePhase], 3
    jb short leaseRet
    mov si, lanBuf+30
    mov di, lanIP
    mov cx, 2
    repe cmpsw
    je short leaseInspect
    mov ax, [lanBuf+30]
    and ax, [lanBuf+32]
    inc ax
    jne short leaseRet
    jmp short leaseInspect
leaseCheckingOffer:
%endif
    cmp al, 2
    je short leaseInspect
    cmp al, 5
%else
    cmp byte [leaseState], 2
    je short leaseInspect
    cmp byte [leaseState], 5
%endif
    jne short leaseRet
leaseInspect:
    call dhEnvelope
    jb short leaseRet
    call dhOptions
    jb short leaseRet
    mov si, tempServer
    call ipPeer
    jb short leaseRet
%ifdef APP190
    cmp byte [leaseState], 6
    je short leaseAck
%endif
    cmp byte [leaseState], 5
    je short leaseAck
    cmp byte [tempMsg], 2
    jne short leaseRet
    mov si, lanBuf+58
    call ipPeer
    jb short leaseRet
    mov di, dhRequested
    movsw
    movsw
    mov si, tempServer
    mov di, dhChosen
    movsw
    movsw
    mov byte [leaseState], 5
    jmp near leaseTx
leaseAck:
%ifdef APP190
    ; Only rebinding may accept a different server for the same IP.
    cmp byte [leasePhase], 5
    je short leaseReplyType
%endif
    mov di, dhChosen
    mov cx, 2
    repe cmpsw
    jne short ackDrop
%ifdef APP190
leaseReplyType:
    cmp byte [tempMsg], 6
    jne short leaseNotNAK
    jmp near leaseExpire
leaseNotNAK:
%endif
    cmp byte [tempMsg], 5
    je short ackTypeOK
ackDrop:
    ret
ackTypeOK:
    mov di, dhRequested
    mov si, lanBuf+58
%ifdef APP190
    xor cx, cx
%endif
%ifdef FULL155
    mov cl, 2
    repe cmpsw
    jne short ackDrop
    mov si, tempMask
%ifdef OPT190F
    call rbMask
    jb short ackDrop
%else
    mov cl, 4
%endif
%else
    mov cx, 2
    repe cmpsw
    jne short ackDrop
    mov si, tempMask
    mov cx, 4
%endif
%ifdef OPT190F
%else
    xor bx, bx
leaseMask:
    lodsb
    mov dl, 8
leaseBit:
    add al, al
    jae short zeroBit
    or bh, bh
    jne short ackDrop
%ifdef FULL155
    inc bx
    jmp short maskNext
%else
    add bl, 1
    jmp short maskNext
%endif
zeroBit:
    mov bh, 1
maskNext:
%ifdef FULL170
    dec dl
    jne short leaseBit
%else
    sub dl, 1
    jne short leaseBit
%endif
    loop leaseMask
    cmp bl, 8
    jb short ackDrop
    cmp bl, 30
    ja short ackDrop
%endif
    ; Keep the existing 65535-second cap even for an infinite lease.
%ifdef FULL170
    mov ax, [tempLease+2]
    xchg ah, al
%else
    mov ah, [tempLease+2]
    mov al, [tempLease+3]
%endif
    cmp word [tempLease], 0
    je short secondsOK
    mov ax, 65535
secondsOK:
    cmp ax, 4
    jb short ackDrop
%ifdef APP190
    ; Anchor the expiry to the REQUEST, never to a late reply. A short
    ; new grant may have expired by the time a delayed ACK is examined.
    mov bx, 18
    mul bx
    mov bp, dx
    mov bx, ax
    call benchNow
    sub ax, [leaseSent]
    sbb dx, [leaseSent+2]
    cmp dx, bp
    jb short leaseAccept
    ja short leaseTooLate
    cmp ax, bx
    jb short leaseAccept
leaseTooLate:
    ret
leaseAccept:
    mov [leaseLimit], bx
    mov [leaseLimit+2], bp
    shr bp, 1
    rcr bx, 1
    mov [leaseNext], bx
    mov [leaseNext+2], bp
    mov si, leaseSent
    mov di, leaseTick
    movsw
    movsw
    mov si, lanBuf+6
    mov di, leaseServerMAC
    mov cx, 3
    rep movsw
    mov si, tempServer
    mov di, dhChosen
    movsw
    movsw
    mov byte [leasePhase], 1
%else
    mov bx, 9
    mul bx
    mov [leaseLimit], ax
    mov [leaseLimit+2], dx
%endif
    mov si, dhRequested
    mov di, lanIP
    movsw
    movsw
    mov si, dhRequested
    mov di, savedIP
    movsw
    movsw
%ifdef FULL155
    mov si, tempMask
    mov cl, 4
    rep movsw
%else
    mov si, tempMask
    mov cx, 4
    rep movsw
%endif
    ; Preserve peerIP. DNS, server and lease follow in the same order
    ; in the temporary options and the shared DOS status block.
%ifdef FULL155
    add di, 4
    mov cl, 8
%else
    add di, 4
    mov cx, 8
%endif
    rep movsw
    mov byte [modeIP], 68
%ifdef APP190
    mov byte [leaseState], 6
%else
%ifdef FULL170
    inc byte [leaseState]
%else
    mov byte [leaseState], 6
%endif
%endif
    ret
dhEnvelope:
    cmp word [lanCount], 283
    jb short notBootp
%ifdef FULL155
%ifdef FULL170
    ; Compare EtherType, IP version, protocol, ports and BOOTP
    ; operation, hardware type and length. Preserve CX=0 on success.
    mov si, dhPattern
    mov di, lanBuf
    mov cx, 11
    xor ax, ax
dhPatternByte:
    lodsb
    add di, ax
    lodsb
    cmp al, [di]
    jne short notBootp
    loop dhPatternByte
    test word [lanBuf+20], 0xffbf
    jne short notBootp
%else
    mov si, lanBuf
    cmp word [si+12], 0x0008
    jne short notBootp
    cmp byte [si+14], 0x45
    jne short notBootp
    cmp byte [si+23], 17
    jne short notBootp
    mov ax, [si+20]
    and ax, 0xffbf
    jne short notBootp
    cmp word [si+34], 0x4300
    jne short notBootp
    cmp word [si+36], 0x4400
    jne short notBootp
    cmp word [si+42], 0x0102
    jne short notBootp
    cmp byte [si+44], 6
    jne short notBootp
%endif
%else
    cmp word [lanBuf+12], 0x0008
    jne short notBootp
    cmp byte [lanBuf+14], 0x45
    jne short notBootp
    cmp byte [lanBuf+23], 17
    jne short notBootp
    mov ax, [lanBuf+20]
    and ax, 0xffbf
    jne short notBootp
    cmp word [lanBuf+34], 0x4300
    jne short notBootp
    cmp word [lanBuf+36], 0x4400
    jne short notBootp
    cmp word [lanBuf+42], 0x0102
    jne short notBootp
    cmp byte [lanBuf+44], 6
    jne short notBootp
%endif
%ifdef FULL170
    mov si, lanBuf+278
    mov di, dhCookie
    mov cl, 2
    repe cmpsw
    jne short notBootp
    mov si, lanBuf+46
    mov di, dhXid
    mov cl, 2
%else
    cmp word [lanBuf+278], 0x8263
    jne short notBootp
    cmp word [lanBuf+280], 0x6353
    jne short notBootp
    mov si, lanBuf+46
    mov di, dhXid
    mov cx, 2
%endif
    repe cmpsw
    jne short notBootp
    mov si, lanBuf+70
    mov di, lanMAC
%ifdef FULL155
    mov cl, 3
    repe cmpsw
    jne short notBootp
%else
    mov cx, 3
    repe cmpsw
    jne short notBootp
%endif
    jmp short dhLengths
notBootp:
    stc
    ret
dhLengths:
    call lanHeaderSum
    jne short notBootp
%ifdef FULL155
    mov si, lanBuf
%ifdef FULL170
    mov ax, [si+16]
    xchg al, ah
%else
    mov ah, [si+16]
    mov al, [si+17]
%endif
    cmp ax, 269
    jb short notBootp
    cmp ax, 1500
    ja short notBootp
    add ax, 14
    cmp ax, [lanCount]
    ja short notBootp
    mov di, si
    add di, ax
    mov [optionsEnd], di
    sub ax, 34
%ifdef FULL170
    mov cx, [si+38]
    xchg ch, cl
%else
    mov ch, [si+38]
    mov cl, [si+39]
%endif
    cmp ax, cx
    jne short notBootp
    cmp word [si+40], 0
    je short goodUDP
    mov word [si+22], 0x1100
    mov ax, [si+38]
    mov [si+24], ax
    add si, 22
%else
    mov ah, [lanBuf+16]
    mov al, [lanBuf+17]
    cmp ax, 269
    jb short notBootp
    cmp ax, 1500
    ja short notBootp
    add ax, 14
    cmp ax, [lanCount]
    ja short notBootp
    mov di, lanBuf
    add di, ax
    mov [optionsEnd], di
    sub ax, 34
    mov ch, [lanBuf+38]
    mov cl, [lanBuf+39]
    cmp ax, cx
    jne short notBootp
    cmp word [lanBuf+40], 0
    je short goodUDP
    mov word [lanBuf+22], 0x1100
    mov ax, [lanBuf+38]
    mov [lanBuf+24], ax
    mov si, lanBuf+22
%endif
    add cx, 12
    call lanChecksum
    jne short notBootp
goodUDP:
    clc
    ret

; Walk bounded DHCP TLVs. Ignore unknown fields and PAD. For repeated
; configuration in a new reply never borrow addresses from the last one.
dhOptions:
    xor ax, ax
    mov di, tempMsg
    mov cx, 25
    rep stosb
    mov si, lanBuf+282
nextTLV:
    cmp si, [optionsEnd]
    jae short brokenTLV
    lodsb
    or al, al
    je short nextTLV
    cmp al, 255
    je short optionEnd
    cmp si, [optionsEnd]
    jae short brokenTLV
%ifdef FULL170
    mov bl, al
    lodsb
    xor ah, ah
    xchg ax, cx
%else
    mov bl, al
    lodsb
    xor ah, ah
    mov cx, ax
%endif
    mov dx, si
    add dx, cx
    cmp dx, [optionsEnd]
    ja short brokenTLV
%ifdef FULL155
    cmp bl, 53
    je short messageOption
    mov di, tempServer
    cmp bl, 54
    je short singleOption
    mov di, tempLease
    cmp bl, 51
    je short singleOption
    mov di, tempMask
    cmp bl, 1
    je short singleOption
    mov di, tempRouter
    mov ax, 4
    cmp bl, 3
    je short listOption
    mov di, tempDNS
    mov al, 8
    cmp bl, 6
    je short listOption
%else
    cmp bl, 53
    je short messageOption
    cmp bl, 54
    je short serverOption
    cmp bl, 51
    je short leaseOption
    cmp bl, 1
    je short maskOption
    cmp bl, 3
    je short routerOption
    cmp bl, 6
    je short dnsOption
%endif
advanceTLV:
    mov si, dx
    jmp short nextTLV
optionEnd:
    clc
    ret
brokenTLV:
    stc
    ret
messageOption:
    cmp cx, 1
    jne short brokenTLV
    lodsb
    mov [tempMsg], al
    jmp short advanceTLV
%ifdef FULL155
; DI already selects the single option.
%else
serverOption:
    mov di, tempServer
    jmp short singleOption
leaseOption:
    mov di, tempLease
    jmp short singleOption
maskOption:
    mov di, tempMask
%endif
singleOption:
    cmp cx, 4
    jne short brokenTLV
    jmp short saveOption
%ifdef FULL155
; AX limits the list to one or two addresses.
%else
routerOption:
    mov di, tempRouter
    mov ax, 4
    jmp short listOption
dnsOption:
    mov di, tempDNS
    mov ax, 8
%endif
listOption:
    cmp cx, 4
    jb short brokenTLV
%ifdef FULL170
    test cl, 3
%else
    mov bl, cl
    and bl, 3
%endif
    jne short brokenTLV
    cmp cx, ax
    jbe short saveOption
    mov cx, ax
saveOption:
    rep movsb
    jmp short advanceTLV

%ifdef FULL170
optionsEnd:
    dw 0
dhPattern:
    db 12,8,1,0,1,0x45,9,17
    db 11,0,1,67,1,0,1,68
    db 5,2,1,1,1,6
%else
optionsEnd:
    dw 0
%endif
%ifdef NET142
    ; Inside the validated BOOTP file field.
%else
%include "DHTEMP.INC"
%endif
