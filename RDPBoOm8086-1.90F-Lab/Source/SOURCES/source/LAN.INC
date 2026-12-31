; Resident IP services. The receiver never sends. With POLL170 the
; foreground can also service approved text. C runs the LAN pump on IRQ0.
; /IP alone excludes all TCP and WebSocket code from the resident image.
lanIP:
    times 4 db 0
%ifdef COM190
%else
%include "PKT.INC"
%endif
lanWeb:
    db 0
leaseState:
    db 0
lanMAC:
    times 6 db 0
lanARP:
    db 8,6
lanType:
    db 8,0
lanHandle:
    dw 0
lanHandleIP:
    dw 0
lanVector:
    dw 0,0
lanSS:
    dw 0
lanSP:
    dw 0
idleOld:
    dw 0,0
%ifdef OPT190F
%else
idleLock:
    db 0
%endif
%ifdef POLL170
; IRQ0 looks only at complete frames, never a partial callback.
ltArrival:
    db 0
%endif
lanSlot:
    db 3
lanCount:
    dw 0
%ifdef FULL170
; While receiving the frame (slot 1) only its driver handle is needed.
; Once the frame is handed to the parser (slot 2), reuse it for the size.
lanRxHandle:
ipSize:
    dw 0
%else
ipSize:
    dw 0
%endif
ident:
    dw 0
%ifdef RAM140
lanStackTop:
    dw 0
%else
lastAttempt:
    dw 0xffff
%endif

; Time base is a BIOS timer count since installation, not wall time.
; Never read/clear the INT 1Ah midnight indication ahead of DOS.
; The INT 1Ch callback only increments the counter and chains with all
; incoming registers and flags intact. No DOS, BIOS or packet calls.
%ifdef APP170F
; One budget for the whole serialized visit, including non-TCP replies.
pfSent:
    db 0
%endif
lanTicks:
    dw 0,0
lanPriorTimer:
    dw 0,0
%ifdef APP170I
%include "DIAG170I.INC"
%endif
lanTimer:
%ifdef APP190
    pushf
    cmp byte [cs:trMode], 5
    jne short trClock
    popf
    jmp far [cs:lanPriorTimer]
trClock:
    popf
%endif
%ifdef APP170I
    push bx
    mov bx, dg1c
    call dgCount
    pop bx
%endif
    pushf
%ifdef APP170H
    call csClockStep
    popf
    jmp far [cs:lanPriorTimer]
csClockStep:
%endif
    add word [cs:lanTicks], 1
    adc word [cs:lanTicks+2], 0
%ifdef APP170H
    ; The viewer code is discarded in non-WEB profiles. Guard before
    ; branching to the sticky age monitor in that optional region.
    cmp byte [cs:lanWeb], 1
    jne short agTickSkipped
    call agTick
agTickSkipped:
%endif
%ifdef VIEW150
    ; Only latch a local stop. No BIOS, screen or packet calls in IRQ.
    ; Profiles without /WEB discard all viewer code and state.
    cmp byte [cs:lanWeb], 0
    je short vwChain
%ifdef APP170F
    cmp byte [cs:vwState], 1
%else
    cmp byte [cs:vwState], 2
%endif
    jb short vwChain
    push ax
    push es
    call vwModifiers
    pop es
    pop ax
vwChain:
%endif
%ifdef APP170H
    ret
%else
    popf
    jmp far [cs:lanPriorTimer]
%endif

%ifdef APP170C
%include "CLOCK170.INC"
%ifdef APP170H
%include "CLOCKSAFE170H.INC"
csLanPump:
    mov byte [cs:ltDOSIdle], 0
    push dx
    call ltPicFree
    pop dx
    jne short csPumpExit
    inc byte [cs:ltIRQ]
    call lanPump
    dec byte [cs:ltIRQ]
csPumpExit:
    ret
%endif
%endif
; Switch stacks before saving registers. C takes a DOS idle hint and
; acquires InDOS once here. Older builds also run the LAN pump.
; The Packet Driver callback itself never invokes DOS.
lanIdle:
    pushf
    cli
%ifdef APP190
    cmp byte [cs:trMode], 5
    je short chainIdle
%endif
%ifdef OPT190F
    cmp word [cs:driverBusy], 0
    jne short chainIdle
%else
    cmp byte [cs:idleLock], 0
    jne short chainIdle
%endif
%ifdef POLL170
%ifdef APP170C
%ifdef OPT190F
%else
    cmp byte [cs:driverBusy], 0
    jne short chainIdle
%endif
    inc byte [cs:ltMarking]
    call lanVisit
    dec byte [cs:ltMarking]
%else
    ; The equality test cleared CF. INC and the stack switch preserve it.
    call lanVisit
%endif
chainIdle:
    popf
    jmp far [cs:idleOld]
lanVisit:
%endif
%ifdef FULL170
    inc byte [cs:idleLock]
%else
    mov byte [cs:idleLock], 1
%endif
    mov [cs:lanSS], ss
    push ax
    mov [cs:lanSP], sp
    mov ax, cs
    mov ss, ax
%ifdef RAM140
    mov sp, [cs:lanStackTop]
%else
    mov sp, [cs:residentCount]
%endif
    push bx
    push cx
    push dx
    push si
    push di
    push bp
    push ds
    push es
    push cs
    pop ds
    push cs
    pop es
    cld
%ifdef POLL170
    jae short ltPrimary
    call ltWork
    jmp short ltRestore
ltPrimary:
%endif
%ifdef APP170C
    cmp byte [ltMarking], 0
    je short lcPump
    sti
    call ltIndicate
%endif
    sti
%ifdef MINRAM
    ; The low-memory build never polls DOS memory blocks.
%else
%ifdef COM190
%else
    cmp byte [benchActive], 0
    je short benchBypass
    call benchVisit
%endif
benchBypass:
%endif
%ifdef APP170C
    jmp short ltRestore
lcPump:
    sti
    call serviceLAN
ltRestore:
%else
    call serviceLAN
%ifdef POLL170
ltRestore:
%endif
%endif
    cli
    pop es
    pop ds
    pop bp
    pop di
    pop si
    pop dx
    pop cx
    pop bx
    mov ss, [cs:lanSS]
    mov sp, [cs:lanSP]
    pop ax
%ifdef FULL170
    dec byte [cs:idleLock]
%else
    mov byte [cs:idleLock], 0
%endif
%ifdef POLL170
    ret
%include "CADENCE.INC"
%else
chainIdle:
    popf
    jmp far [cs:idleOld]

%include "CADENCE.INC"
%endif

serviceLAN:
%ifdef APP190
    cmp byte [trMode], 5
    jne short trService
    ret
trService:
    cmp byte [skBootWait], 2
    jb short trBootDone
    call skDeferred
trBootDone:
%endif
%ifdef APP170F
    cmp byte [lanWeb], 0
    je short pfNoSound
    call pfAudioTick
pfNoSound:
%endif
    cmp byte [pendingKB], 0
    je short addressReady
%ifdef APP170C
    mov ax, 0x40
    mov es, ax
    mov ax, [es:19]
    call lcSize
    push cs
    pop es
%else
    call refreshSize
    push cs
    pop es
%endif
addressReady:
%ifdef APP181
    cmp byte [skArmed], 0
    je short skNoPump
%ifdef APP190
%ifdef COM190
%else
    ; Simultaneous offers: give the queued LAN frame one first visit.
    ; Never starve a COM request under a stream of unrelated packets.
    cmp byte [trMode], 1
    jne short trSerialVisit
    cmp byte [skLive], 0
    jne short trSerialVisit
    cmp byte [lanSlot], 2
    jne short trSerialVisit
    mov al, [uRxHead]
    cmp al, [uRxTail]
    je short trSerialVisit
    cmp byte [tmYielded], 0
    jne short trSerialVisit
    inc byte [tmYielded]
    jmp short skNoPump
trSerialVisit:
    mov byte [tmYielded], 0
%endif
%endif
    call skVisit
    push cs
    pop es
skNoPump:
%ifdef APP190
    cmp byte [trMode], 4
    jne short trNetVisit
    ret
trNetVisit:
    cmp byte [lanSlot], 1
    jne short tmHaveSlot
    ret
tmHaveSlot:
%endif
%endif
%ifdef COM190
ltBound:
lanCall:
    ret
%else
    cmp byte [lanOwner], 1
    jne short checkBound
    call probeLAN
checkBound:
    cmp byte [lanOwner], 2
    jne short lanReturn
    cmp byte [lanWeb], 0
    je short lanVectorCheck
    call umExpire
    ; DOS may issue another INT 28h from console I/O before the caller
    ; drains 4402h. Hold the next frame in lanSlot until the read.
    cmp byte [umMode], 3
    je short lanReturn
lanVectorCheck:
    call packetGet
    cmp bx, [lanVector]
    jne short lanLost
    cmp ax, [lanVector+2]
    jne short lanLost
    push cs
    pop es
%ifdef POLL170
ltBound:
%ifdef APP170F
    mov byte [pfSent], 0
%endif
%endif
    cmp byte [leaseState], 0
    je short idleCheck
    call leaseClock
%ifdef APP190
    ; If a reply already took the last visit, reserve one send for DHCP.
    ; Only a completed callback can be skipped. Give UDP the opportunity
    ; to complete renewal even on the tick when rebinding comes due.
    cmp byte [leaseState], 6
    jne short idleCheck
    cmp bl, 2
    je short lanRenewBehind
    cmp bl, 4
    jne short idleCheck
lanRenewBehind:
    cmp byte [lanSlot], 2
    jne short lockBuffer
    cmp byte [lanBuf+23], 17
    jne short pollTimers
%endif
idleCheck:
    cmp byte [lanSlot], 2
    jne short pollIdle
    call processFrame
    ; Keep ownership of the shared slot until timers have also run.
    ; Otherwise one incoming frame per idle call can starve a renewal
    ; or a TCP retry indefinitely, even if all frames were unrelated.
    jmp short pollTimers
lanReturn:
    ret
%ifdef APP190
lanLost:
    mov byte [lanSlot], 3
    mov byte [lanOwner], 3
%ifdef NET142
    cmp byte [lanWeb], 0
    je short ntNoWeb
%ifdef APP181
    cmp byte [skLive], 0
    jne short ntNoWeb
%endif
    call tcpForget
ntNoWeb:
%endif
    ret
%endif
pollIdle:
    cmp byte [leaseState], 1
    je short lockBuffer
%ifdef APP190
    cmp byte [leaseState], 6
    jne short lanNoRenew
    cmp byte [leasePhase], 2
    je short lockBuffer
    cmp byte [leasePhase], 4
    je short lockBuffer
lanNoRenew:
%endif
    cmp byte [lanWeb], 0
    je short lanReturn
    cmp byte [tcpState], 0
    je short lanReturn
lockBuffer:
    ; The timer may need the frame buffer for a retransmission.
    pushf
    cli
    cmp byte [lanSlot], 0
    jne short pollBusy
    mov byte [lanSlot], 3
    popf
pollTimers:
    cmp byte [leaseState], 1
    jne short pollTCP
    call leaseStart
    jmp short pollComplete
pollTCP:
%ifdef APP190
    ; The slot is now ours. Never overwrite an inbound packet or an
    ; outstanding callback while assembling a DHCP renewal.
    cmp byte [leaseState], 6
    jne short lanNoRenewTx
    cmp byte [pfSent], 0
    jne short lanNoRenewTx
    call leaseRenew
lanNoRenewTx:
%endif
    cmp byte [lanWeb], 0
    je short pollComplete
%ifdef APP181
    cmp byte [skLive], 0
    jne short pollComplete
%endif
    call tcpPoll
pollComplete:
    mov byte [lanSlot], 0
    ret
pollBusy:
    popf
    ret
%ifdef APP190
%else
lanLost:
    mov byte [lanSlot], 3
    mov byte [lanOwner], 3
%ifdef NET142
    cmp byte [lanWeb], 0
    je short ntNoWeb
%ifdef APP181
    cmp byte [skLive], 0
    jne short ntNoWeb
%endif
    call tcpForget
ntNoWeb:
%endif
    ret
%endif

%ifdef RAM140
; Once the slot opens, even an immediate callback may destroy all of
; BIND.INC. Only permanent code may run from this point onward.
lanReady:
%ifdef FULL170
    mov byte [lanOwner], 2
    jmp short pollComplete
%else
    mov byte [lanOwner], 2
    mov byte [lanSlot], 0
    ret
%endif
%else
%include "BIND.INC"
%endif
lanCall:
    push ds
    push es
    call word [cs:packetEntry]
    pop es
    pop ds
    cld
    ret

; Packet driver v1.09 two-stage receive. Offer one fixed buffer.
%ifdef FULL155
lanReceive:
    pushf
    cli
    push ds
    push cs
    pop ds
    or ax, ax
    jne short lanFilled
%ifdef APP190
    cmp byte [trMode], 4
    jae short noRoom
%endif
    cmp byte [lanSlot], 0
    jne short noRoom
    cmp bx, [lanHandle]
    je short lanSize
    cmp bx, [lanHandleIP]
    jne short noRoom
lanSize:
    cmp cx, 42
    jb short noRoom
    cmp cx, 1514
    ja short noRoom
%ifdef FULL170
    inc byte [lanSlot]
    mov [lanCount], cx
%else
    mov byte [lanSlot], 1
    mov [lanCount], cx
%endif
    mov [lanRxHandle], bx
    push cs
    pop es
    mov di, lanBuf
    jmp short rxEnd
noRoom:
    xor di, di
    mov es, di
    jmp short rxEnd
lanFilled:
    cmp ax, 1
    jne short rxEnd
    cmp byte [lanSlot], 1
    jne short rxEnd
    cmp bx, [lanRxHandle]
    jne short rxEnd
    cmp cx, [lanCount]
    jne short rxDiscard
%ifdef FULL170
%ifdef POLL170
    push ax
    mov al, [lanTicks]
    mov [ltArrival], al
    pop ax
%endif
    inc word [pktGot]
    inc byte [lanSlot]
%else
    add word [pktGot], 1
    mov byte [lanSlot], 2
%endif
rxEnd:
    pop ds
    popf
    retf
%ifdef FULL170
rxDiscard:
    dec byte [lanSlot]
%else
rxDiscard:
    mov byte [lanSlot], 0
%endif
    jmp short rxEnd
%else
lanReceive:
    pushf
    cli
    or ax, ax
    jne short lanFilled
    cmp byte [cs:lanSlot], 0
    jne short noRoom
    cmp bx, [cs:lanHandle]
    je short lanSize
    cmp bx, [cs:lanHandleIP]
    jne short noRoom
lanSize:
    cmp cx, 42
    jb short noRoom
    cmp cx, 1514
    ja short noRoom
    mov byte [cs:lanSlot], 1
    mov [cs:lanCount], cx
    mov [cs:lanRxHandle], bx
    push cs
    pop es
    mov di, lanBuf
    jmp short rxEnd
noRoom:
    xor di, di
    mov es, di
    jmp short rxEnd
lanFilled:
    cmp ax, 1
    jne short rxEnd
    cmp byte [cs:lanSlot], 1
    jne short rxEnd
    cmp bx, [cs:lanRxHandle]
    jne short rxEnd
    cmp cx, [cs:lanCount]
    jne short rxDiscard
    add word [cs:pktGot], 1
    mov byte [cs:lanSlot], 2
rxEnd:
    popf
    retf
rxDiscard:
    mov byte [cs:lanSlot], 0
    jmp short rxEnd
%endif
%ifdef FULL170
; lanRxHandle aliases ipSize in this build.
%else
lanRxHandle:
    dw 0
%endif

unicast:
%ifdef FULL170
    test byte [si], 1
%else
    mov al, [si]
    and al, 1
%endif
    jne short groupMac
    mov ax, [si]
    or ax, [si+2]
    or ax, [si+4]
    ret
groupMac:
    xor ax, ax
    ret
processFrame:
    mov si, lanBuf+6
    call unicast
    je short lanDrop
    mov di, lanMAC
    mov cx, 3
    repe cmpsw
    je short lanDrop
    ; Filter destination once. Only ARP and DHCP can use broadcast.
%ifdef OPT190F
    xor dx, dx
%endif
%ifdef FULL170
    mov si, lanBuf
    mov di, lanMAC
    mov cl, 3
%else
    mov si, lanBuf
    mov di, lanMAC
    mov cx, 3
%endif
    repe cmpsw
    je short lanLocal
%ifdef FULL155
    mov si, lanBuf
    lodsw
    and ax, [si]
    and ax, [si+2]
    inc ax
%else
    mov ax, [lanBuf]
    and ax, [lanBuf+2]
    and ax, [lanBuf+4]
    cmp ax, 0xffff
%endif
    jne short lanDrop
%ifdef OPT190F
    inc dx
lanLocal:
    ; DX is zero for our own MAC and one for an all-ones MAC.
    cmp byte [lanIP], 0
    je short lanDiscover
    cmp word [lanBuf+12], 8
    jne short lanArp
    cmp byte [lanBuf+23], 17
    je short lanDiscover
    or dx, dx
    je short ipInput
    ret
%else
    cmp byte [lanIP], 0
%ifdef APP190
    je short lanDiscover
    cmp word [lanBuf+12], 8
    jne short lanArp
    cmp byte [lanBuf+23], 17
    jne short lanDrop
%else
    jne short lanArp
%endif
%endif
lanDiscover:
%ifdef RAM140
    ; An empty address on a static installation must never enter the
    ; DHCP region, which can now be used as a stack.
    cmp byte [leaseState], 0
    je short lanDrop
%endif
    jmp near leasePacket
%ifdef OPT190F
%else
lanLocal:
    cmp byte [lanIP], 0
    je short lanDiscover
    cmp word [lanBuf+12], 8
%ifdef APP190
    jne short lanArp
    cmp byte [lanBuf+23], 17
    je short lanDiscover
    jmp short ipInput
%else
    je short ipInput
%endif
%endif
lanArp:
    cmp word [lanBuf+12], 0x0608
    jne short lanDrop
    jmp near arpInput
lanDrop:
    ret
ipInput:
%ifdef FULL155
    mov si, lanBuf+14
    cmp byte [si], 0x45
    jne short lanDrop
%ifdef FULL170
    test word [si+6], 0xffbf
%else
    mov ax, [si+6]
    and ax, 0xffbf
%endif
    jne short lanDrop
    cmp byte [si+8], 0
    je short lanDrop
%ifdef FULL170
    mov ax, [si+2]
    xchg ah, al
%else
    mov ah, [si+2]
    mov al, [si+3]
%endif
%else
    cmp byte [lanBuf+14], 0x45
    jne short lanDrop
    mov ax, [lanBuf+20]
    and ax, 0xffbf
    jne short lanDrop
    cmp byte [lanBuf+22], 0
    je short lanDrop
    mov ah, [lanBuf+16]
    mov al, [lanBuf+17]
%endif
    cmp ax, 28
    jb short lanDrop
    mov [ipSize], ax
    add ax, 14
    jb short lanDrop
    cmp ax, [lanCount]
    ja short lanDrop
    call lanHeaderSum
    jne short lanDrop
    mov si, lanBuf+26
    call ipPeer
    jb short lanDrop
    add si, 4
    mov di, lanIP
%ifdef FULL170
    cmpsw
    jne short lanDrop
    cmpsw
    jne short lanDrop
%else
    mov cx, 2
    repe cmpsw
    jne short lanDrop
%endif
    mov al, [lanBuf+23]
    cmp al, 1
    je short icmpInput
    cmp al, 6
    jne short ipDiscard
    cmp byte [lanWeb], 0
    je short ipDiscard
%ifdef APP181
    cmp byte [skLive], 0
    jne short ipDiscard
%endif
    jmp near tcpIn
ipDiscard:
    ret
%ifdef OPT190F
; Shared DHCP and /APPLY prefix check. This must be below pingEnd:
; a static /WEB boot can overwrite the entire DHCP block with its stack.
; DS:SI addresses a 4-byte mask. CF clear for contiguous /8 through /30.
rbMask:
    xor bx, bx
    mov cx, 4
rbOctet:
    lodsb
    mov dl, 8
rbBit:
    add al, al
    jae short rbZero
    or bh, bh
    jne short rbMaskBad
    inc bx
    jmp short rbMore
rbZero:
    mov bh, 1
rbMore:
    dec dl
    jne short rbBit
    loop rbOctet
    sub bl, 8
    cmp bl, 22
    ja short rbMaskBad
    clc
    ret
rbMaskBad:
    stc
    ret
%endif
ipPeer:
%ifdef FULL170
    ; Reject 0 and 224..255 with one unsigned interval test.
    mov al, [si]
    dec ax
    cmp al, 223
    jae short ipReject
    cmp al, 126
    je short ipReject
%else
    mov al, [si]
    or al, al
    je short ipReject
    cmp al, 127
    je short ipReject
    cmp al, 224
    jae short ipReject
%endif
    mov ax, [si]
    cmp ax, [lanIP]
    jne short ipOK
    mov ax, [si+2]
    cmp ax, [lanIP+2]
    je short ipReject
ipOK:
    clc
    ret
ipReject:
    stc
    ret
icmpInput:
    cmp word [lanBuf+34], 8
    jne short ipDiscard
    mov cx, [ipSize]
    sub cx, 20
%ifdef FULL170
    mov si, lanBuf+34
    push cx
    push si
    call lanChecksum
    pop si
    pop cx
    jne short ipDiscard
%else
    mov si, lanBuf+34
    call lanChecksum
    jne short ipDiscard
%endif
%ifdef FULL155
    ; A verified ICMP sum leaves AX zero.
%ifdef FULL170
    mov [si], ax
    mov [si+2], ax
%else
    mov si, lanBuf+34
    mov [si], ax
    mov [si+2], ax
    mov cx, [ipSize]
    sub cx, 20
%endif
    push cx
    call lanChecksum
%else
    mov byte [lanBuf+34], 0
    mov word [lanBuf+36], 0
    mov si, lanBuf+34
    mov cx, [ipSize]
    sub cx, 20
    push cx
    call lanChecksum
%endif
    mov [lanBuf+36], ax
    pop cx
    mov al, 1
%ifdef FULL170
    jmp short lanSendIP
%else
    jmp near lanSendIP
%endif

arpRequest:
    dw 0x0100,8,0x0406,0x0100
arpDrop:
    ret
arpInput:
    mov si, lanBuf+14
    mov di, arpRequest
%ifdef FULL155
    mov cx, 4
    repe cmpsw
    jne short arpDrop
    ; Each completed repeat leaves CX zero.
    mov di, lanBuf+6
    mov cl, 3
    repe cmpsw
    jne short arpDrop
    mov si, lanBuf+38
    mov di, lanIP
    mov cl, 2
%else
    mov cx, 4
    repe cmpsw
    jne short arpDrop
    ; SI now points at the ARP sender MAC.
    mov di, lanBuf+6
    mov cx, 3
    repe cmpsw
    jne short arpDrop
    mov si, lanBuf+38
    mov di, lanIP
    mov cx, 2
%endif
    repe cmpsw
    jne short arpDrop
    mov si, lanBuf+28
    mov ax, [si]
    or ax, [si+2]
    je short arpBuild
    call ipPeer
    jb short arpDrop
arpBuild:
    mov word [lanBuf+20], 0x0200
    mov si, lanBuf+22
    mov di, lanBuf+32
%ifdef FULL155
%ifdef FULL170
    mov cl, 5
    rep movsw
    mov di, lanBuf+22
%else
    mov cx, 5
    rep movsw
    mov di, lanBuf+22
%endif
    mov si, lanMAC
    movsw
    movsw
    movsw
    mov si, lanIP
    movsw
    movsw
    mov cl, 42
%else
    mov cx, 5
    rep movsw
    mov di, lanBuf+22
    mov si, lanMAC
    movsw
    movsw
    movsw
    mov si, lanIP
    movsw
    movsw
    mov cx, 42
%endif
    jmp short lanEmit
; Input AL protocol, CX payload bytes. The peer is still at +6 / +26.
lanSendIP:
    mov di, lanBuf+12
    mov [di+11], al
    mov ax, 8
    stosw
    mov al, 0x45
    stosw
    add cx, 20
    mov al, ch
    mov ah, cl
    stosw
    add cx, 14
    push cx
    mov ax, [ident]
    inc ax
    mov [ident], ax
    stosw
    xor ax, ax
    stosw
    mov byte [di], 64
    mov [di+2], ax
    mov si, lanBuf+26
    mov di, lanBuf+30
    movsw
    movsw
    mov si, lanIP
    mov di, lanBuf+26
    movsw
    movsw
    call lanHeaderSum
    mov [lanBuf+24], ax
    pop cx
lanEmit:
    mov si, lanBuf+6
    mov di, lanBuf
    movsw
    movsw
    movsw
    mov si, lanMAC
    movsw
    movsw
    movsw
    cmp cx, 60
    jae short lanSend
%ifdef FULL155
    mov di, lanBuf
    add di, cx
    mov al, 60
    sub al, cl
    mov cl, al
    xor al, al
    rep stosb
    mov cl, 60
%else
    mov di, lanBuf
    add di, cx
    mov ax, cx
    mov cx, 60
    sub cx, ax
    xor ax, ax
    rep stosb
    mov cx, 60
%endif
lanSend:
%ifdef APP170F
    inc byte [pfSent]
%endif
    mov si, lanBuf
    mov ax, 0x0400
    call lanCall
    jb short emitEnd
%ifdef FULL170
    inc word [pktSent]
%else
    add word [pktSent], 1
%endif
emitEnd:
    ret

lanHeaderSum:
    mov si, lanBuf+14
    mov cx, 20
; Little-endian one's complement, including odd-length messages.
; Return AX and ZF together. A verified packet yields AX=0, ZF=1.
lanChecksum:
    push bx
    xor bx, bx
    shr cx, 1
    pushf
%ifdef FULL170
    jcxz short lanOdd
%else
    or cx, cx
    je short lanOdd
%endif
lanSum:
    lodsw
    add bx, ax
    adc bx, 0
    loop lanSum
lanOdd:
    popf
    jae short summed
    xor ax, ax
    lodsb
    add bx, ax
    adc bx, 0
summed:
    mov ax, bx
    xor ax, 0xffff
    pop bx
    ret

%endif
; ECHO IP>RDPINFO is handled entirely at the DOS PC. Use the BIOS
; teletype service to avoid redirecting the answer to RDPINFO again.
%ifdef COM190
%else
localIP:
    mov ah, 15
    int 0x10
    mov bl, 7
%ifdef APP190
    mov si, tmOffline
    cmp byte [trMode], 4
    jae short ipPrint
%endif
    mov si, waiting
    cmp byte [lanOwner], 2
    jne short ipPrint
    mov si, finding
    cmp byte [lanIP], 0
    je short ipPrint
%ifdef FULL155
    mov si, ipTitle
ipField:
    call ipPrint
    lodsw
    push si
%ifdef FULL170
    xchg ax, si
    call ipAddress
%else
    mov si, ax
    call ipAddress
%endif
    pop si
    cmp byte [leaseState], 6
    jne short ipFinishLine
    cmp si, ipNewline
    jb short ipField
    jmp short ipPrint
%else
    mov si, ipTitle
    call ipPrint
    mov si, lanIP
    call ipAddress
    cmp byte [leaseState], 6
    jne short ipFinishLine
    mov si, ipMask
    call ipPrint
    mov si, savedIP+4
    call ipAddress
    mov si, ipGateway
    call ipPrint
    mov si, savedIP+8
    call ipAddress
    mov si, ipDNS
    call ipPrint
    mov si, dnsIP
    call ipAddress
    mov al, 32
    call ipChar
    call ipAddress
    jmp short ipFinishLine
%endif
ipAddress:
    mov cx, 4
%ifdef FULL170
ipPart:
    lodsb
%else
ipPart:
    xor ax, ax
    lodsb
%endif
    call ipNumber
    dec cx
    je short ipDone
    mov al, 46
    call ipChar
    jmp short ipPart
ipFinishLine:
    mov si, ipNewline
%endif
ipPrint:
    lodsb
    or al, al
    je short ipDone
    call ipChar
    jmp short ipPrint
%ifdef COM190
%else
ipNumber:
%ifdef FULL170
    ; Only octets arrive here. AAM gives quotient AH and digit AL.
    aam
    or ah, ah
    je short ipDigitOut
    push ax
    mov al, ah
    call ipNumber
    pop ax
ipDigitOut:
%else
    xor dx, dx
    mov di, 10
    div di
    or ax, ax
    je short ipDigitOut
    push dx
    call ipNumber
    pop dx
ipDigitOut:
    mov al, dl
%endif
    add al, 48
%endif
ipChar:
    push bx
    push cx
    push si
    mov ah, 14
    int 0x10
    pop si
    pop cx
    pop bx
ipDone:
    ret
%ifdef COM190
%else
waiting:
    db 'Packet driver unavailable.',13,10,0
finding:
    db 'Waiting for DHCP.',13,10,0
%ifdef FULL155
ipTitle:
    db 'IP address ',0
    dw lanIP
ipMask:
    db 13,10,'Mask ',0
    dw savedIP+4
ipGateway:
    db 13,10,'Gateway ',0
    dw savedIP+8
ipDNS:
    db 13,10,'DNS ',0
    dw dnsIP
    db 32,0
    dw dnsIP+4
%else
ipTitle:
    db 'IP address ',0
ipMask:
    db 13,10,'Mask ',0
ipGateway:
    db 13,10,'Gateway ',0
ipDNS:
    db 13,10,'DNS ',0
%endif
%endif
ipNewline:
    db 13,10,0

; IN and OUT share this buffer, protected by lanSlot.
%ifdef RAM140
    align 2, db 0
%endif
lanBuf:
%ifdef RAM140
; lanOwner can only transition from waiting to bound or lost. lanSlot
; stays locked throughout retries. The table, callback and vector lookup
; remain outside this region. The full MTU and padding stay unchanged.
%ifdef COM190
%else
lastAttempt:
%ifdef APP190
    dw 0xffee
%else
    dw 0xffff
%endif
%include "PROBE.INC"
%include "BIND.INC"
%endif
lanBindEnd:
%ifdef NET142
; After UDP validation the unused BOOTP file field is scratch. Keep
; its extent inside bytes 150..277, before the DHCP cookie and TLVs.
%include "DHTEMP.INC"
; INIT copies all fields into wire before setIdle installs the poller.
; The first packet can then overwrite both the bind code and this text.
%define INITTXT_OVERLAY
%include "INITTXT.INC"
%ifdef POLL170
%include "PORT.INC"
%ifdef APP170C
%include "SET170C.INC"
%include "INITC.INC"
%else
%include "IDLESET.INC"
%endif
%endif
%ifdef APP170F
; INIT only. With no confirmed keyboard intercept use E's BIOS prompt.
; A null vector, a short or wrapped table, a non-ROM address, a BIOS
; error or an absent feature bit never enables the asynchronous path.
pfProbe:
    cmp byte [lanWeb], 1
    jne short pfNoAT
    xor ax, ax
    mov es, ax
    cmp word [es:86], 0
    je short pfNoAT
    push ds
    mov ax, 0xc000
    stc
    int 0x15
    pop ds
    cld
    jb short pfNoAT
    or ah, ah
    jne short pfNoAT
    cmp bx, 65530
    ja short pfNoAT
    mov ax, bx
    add ax, 5
    mov cl, 4
    shr ax, cl
    mov dx, es
    cmp dx, 0xc000
    jb short pfNoAT
    add ax, dx
    jb short pfNoAT
    ; The length excludes the two-byte size field. Validate the
    ; entire advertised table against both segment and physical wrap.
    mov ax, [es:bx]
    cmp ax, 8
    jb short pfNoAT
    add ax, bx
    jb short pfNoAT
    inc ax
    je short pfNoAT
    shr ax, cl
    add ax, dx
    jb short pfNoAT
    test byte [es:bx+5], 16
    je short pfNoAT
    mov byte [pfAT], 1
pfNoAT:
    ret
%endif
%ifdef APP190
%ifdef COM190
%else
    ; The profile parser finishes before the packet callback is installed.
    ; Use the remaining bytes of the full-size 1516-byte receive slot.
%include "TRINIT.INC"
%endif
%endif
initTextEnd:
%endif
%ifdef COM190
    align 2, db 0
%else
    times 1516-($-lanBuf) db 0
%endif
%else
    times 1516 db 0
%endif
pingEnd:
; The stack uses the next 768 bytes after the last enabled feature.
%ifdef COM190
    ; No Ethernet callback. INIT becomes two 128-byte UART rings at
    ; lanBuf and the full 768-byte stack immediately below leaseEnd.
    ; The build checks clearance before accepting the image.
%else
%include "LEASE.INC"
%endif
%ifdef NET142
    align 2, db 0
%endif
leaseEnd:
%ifdef OPT190F
; The caller preserves ES as needed. Return the original comparison
; flags with no DOS call and no reads through a redirected vector.
rbBdaKeys:
    mov ax, 0x40
    mov es, ax
    mov ax, [es:26]
    cmp ax, [es:28]
    ret
rbStopChord:
    mov ax, 0x40
    mov es, ax
    mov al, [es:23]
    and al, 7
    cmp al, 7
    ret
%endif
%ifdef APP181
%include "UART181.INC"
%include "SLINK181.INC"
%include "SKVM181.INC"
%ifdef APP190
%include "TRANS190B.INC"
%endif
%ifdef APP190
%ifdef COM190
%else
%include "APPLYSYS190.INC"
%endif
%endif
%endif
%ifdef COM190
%include "COMCORE.INC"
%else
%include "TCP.INC"
%include "WS.INC"
%include "UMIO.INC"
%endif
%include "POPUP.INC"
%ifdef APP170F
; Keep the contiguous FASTVIEW header immediately before tcpStore.
ovWorkspace:
%ifdef APP190
    dw pfArena
%else
    dw 0
%endif
%include "OVERLAY170F.INC"
%include "POPSTATE170F.INC"
%endif
%ifdef NET142
%ifdef FULL152
    ; FASTVIEW below supplies the network text sender.
%else
%include "NETTEXT.INC"
%endif
%endif
%ifdef RAM140
    align 2, db 0
%endif
%ifdef LABMODULES
%ifdef VIEW150
%ifdef POLL170
%ifdef APP170C
%include "APP170C.INC"
%else
%include "IDLE170.INC"
%endif
%endif
; The text builds use the integrated viewer and their own consent gates.
%include "VTEXT.INC"
%include "VIEW.INC"
%else
%include "PULSE140.INC"
%include "KEYS.INC"
%include "KEYGATE.INC"
%include "POINTER.INC"
%endif
%ifdef FULL152
%ifdef APP170H
%include "INITIAL170H.INC"
%include "EXPIRE170H.INC"
%include "LOCK170H.INC"
%endif
%ifdef APP170H
%include "AGESTICK170H.INC"
%endif
%include "FASTVIEW.INC"
%else
%include "DELTA.INC"
%ifdef STREAM141
%include "STREAM.INC"
%endif
%endif
%endif
webEnd:
; HTTP request and retained response share 1536 bytes, overlaying
; INIT only after CONFIG.SYS has installed the resident part.
; The local demo borrows 256 bytes for a VBE descriptor followed by
; 1024 for text under idleLock, only when TCP and updates are idle.
; The remaining 256 bytes precede the separate 768-byte stack.
vbeInfo:
popSave:
tcpStore:
%ifdef APP190
; While WAIT is acknowledged and the user is deciding, only short
; control records (up to +514 for LAN and +397 for COM) are permitted.
; No row detector, compression, /MAJ or local modal display owns the slot.
; Close wipes the tail before READY. These aliases emit no bytes.
%ifdef COM190
pfArena equ tcpStore+432
kvmStoreEnd equ tcpStore+1280
kvmRunEnd equ kvmStoreEnd
%else
pfArena equ tcpStore+688
kvmStoreEnd equ tcpStore+1536
; UART activation is deferred until after the loader has returned.
; The two 128-byte rings can occupy the tail of the discarded parser.
; Both are outside the retained frame and below any appended stack.
uRxBuf equ kvmStoreEnd
uTxBuf equ kvmStoreEnd+128
kvmRunEnd equ kvmStoreEnd+256
%endif
%endif
; Only CONFIG.SYS installs the timer. The handler and saved vector
; are resident, while this setup routine can be reused after INIT.
lanSetTimer:
%ifdef APP170F
    call pfProbe
%endif
    mov ax, 0x351c
    int 0x21
    mov [lanPriorTimer], bx
    mov [lanPriorTimer+2], es
    mov dx, lanTimer
    mov ax, 0x251c
    int 0x21
    ret
