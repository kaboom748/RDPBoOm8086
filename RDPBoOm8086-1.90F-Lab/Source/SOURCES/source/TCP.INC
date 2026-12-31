; One passive TCP connection for the fixed inventory handshake on port 8086.
; All routines run in the serialized foreground poller, DS = ES = CS, DF = 0.
; Only contiguous HTTP headers reach wsReply. The single buffer then holds
; the immutable reply until acknowledged. No general-purpose stream API.
; Odd states await an ACK. 1 SYN, 2 HTTP, 3 FIN, 4 peer FIN, 5 live
; response, 6 live idle, 7 final FIN after peer closure.
tcpIn:
%ifdef VIEW150
    ; Incoming traffic is processed before tcpPoll. An ACK already in
    ; the receive slot cannot revive a connection after a long DOS stall.
    cmp byte [vwState], 0
    je short vwIncoming
    call vwAge
    jae short vwIncoming
    jmp near tcpForget
vwIncoming:
%endif
    mov cx, [ipSize]
%ifdef FULL155
    ; Unsigned subtraction rejects both short and oversized packets.
    sub cx, 40
    cmp cx, 1460
    ja short tcpIgnore
%else
    cmp cx, 40
    jb short tcpIgnore
    cmp cx, 1500
    ja short tcpIgnore
%endif
    mov bx, lanBuf
    cmp word [bx+36], 0x961f
    jne short tcpIgnore
    cmp word [bx+34], 0
    je short tcpIgnore
%ifdef FULL155
    add cx, 20
    mov al, [bx+46]
%else
    sub cx, 20
    mov al, [bx+46]
%endif
    and al, 0xf0
    shr al, 1
    shr al, 1
    xor ah, ah
%ifdef FULL155
    cmp al, 20
    jb short tcpIgnore
%else
    cmp ax, 20
    jb short tcpIgnore
%endif
    ; Keep payload length and pointer in BP and BX until consumption.
    ; The checksum helper may use general-purpose scratch registers.
    mov bp, cx
    sub bp, ax
    jb short tcpIgnore
%ifdef FULL155
    add ax, lanBuf+34
%else
    add ax, bx
    add ax, 34
%endif
%ifdef FULL170
    ; tcpSum and lanChecksum preserve BX and BP. CX returns zero.
    mov bx, ax
    call tcpSum
%else
    push ax
    push bp
    call tcpSum
    pop bp
    pop bx
%endif
    or ax, ax
    jne short tcpIgnore
    mov al, [lanBuf+47]
    and al, 0x3f
    cmp al, 0x20
    jae short tcpIgnore
    mov si, lanBuf+6
    mov di, tcpPeer
%ifdef FULL151
    ; State 8 has no active connection. A new SYN takes precedence
    ; over a queued second reset and replaces all old peer information.
    mov ah, [tcpState]
    and ah, 7
%else
    cmp byte [tcpState], 0
%endif
    jne short tcpKnown
    cmp al, 2
    jne short tcpIgnore
    or bp, bp
    je short tcpSyn
tcpIgnore:
    ret

tcpSyn:
%ifdef NET142
    ; No grant follows a previous peer into the new connection.
%ifdef FULL170
    mov [tdAccess], ah
%else
    mov byte [tdAccess], 0
%endif
%endif
    ; Bind to the original source MAC, LAN address and port.
    movsw
    movsw
    movsw
    add si, 14
    movsw
    movsw
    add si, 4
    movsw
%ifdef FULL155
    inc si
    inc si
    movsw
    movsw
%else
    add si, 2
    movsw
    movsw
%endif
%ifdef FULL152
    call fvOptions
%endif
    mov si, tcpIsn
%ifdef FULL154
    mov di, tcpAck
    push di
    movsw
    movsw
    pop di
%else
    mov di, tcpAck
    movsw
    movsw
    mov di, tcpAck
%endif
    mov cx, 1
    call tcpAdd
    call benchNow
    add word [tcpNonce], 0x0101
    xor ax, [tcpNonce]
    mov [tcpSeq], ax
    mov ax, [tcpIsn]
    xor ax, [tcpIsn+2]
    xor ax, [tcpPort]
    mov [tcpSeq+2], ax
    mov [tcpUsed], bp
%ifdef FULL170
    mov al, 1
    jmp near tcpSet
%else
    mov byte [tcpState], 1
    jmp near tcpArm
%endif

tcpKnown:
%ifdef FULL170
    mov cl, 3
    repe cmpsw
%else
    mov cx, 3
    repe cmpsw
%endif
    jne short tcpIgnore
    add si, 14
    mov cl, 2
    repe cmpsw
    jne short tcpIgnore
    add si, 4
    cmpsw
    jne short tcpIgnore
%ifdef FULL155
    inc si
    inc si
    ; SI now points at SEG.SEQ, DI at the initial peer sequence.
%else
    add si, 2
    ; SI now points at SEG.SEQ, DI at the initial peer sequence.
%endif
    cmp al, 2
    jne short tcpEstablished
%ifdef FULL155
    ; AH holds tcpState masked to its live low three bits.
    cmp ah, 1
    jne short tcpDrop
%else
    cmp byte [tcpState], 1
    jne short tcpDrop
%endif
    or bp, bp
    jne short tcpDrop
    mov cl, 2
    repe cmpsw
    jne short tcpDrop
    jmp near tcpReplay

tcpEstablished:
    mov di, tcpAck
    mov cl, 2
    repe cmpsw
    jne short tcpOld
%ifdef FULL170
    test al, 4
    jne short tcpForget
%else
    mov ah, al
    and ah, 4
    jne short tcpForget
%endif
    and al, 0x12
    cmp al, 0x10
    jne short tcpDrop
    ; DI now points to tcpGoal, directly after tcpAck.
    mov cl, 2
    repe cmpsw
    jne short tcpDrop
%ifdef VIEW150
    ; Only a matching ACK can change the peer's receive window.
%ifdef FULL170
    ; Preserve AH (state) across the window update.
    mov dl, [si+3]
    mov dh, [si+2]
    ; Acknowledgements define the effective window for both viewer gates.
    cmp dx, [fvMSS]
    jbe short tcpWindowOK
    mov dx, [fvMSS]
tcpWindowOK:
    mov [vwWindow], dx
%else
    mov ah, [si+2]
    mov al, [si+3]
    mov [vwWindow], ax
%endif
%endif
%ifdef FULL155
%ifdef FULL170
    test ah, 1
    je short tcpReady
%else
    mov al, [tcpState]
    mov ah, al
    and ah, 1
    je short tcpReady
%endif
%else
    mov al, [tcpState]
    and al, 1
    je short tcpReady
%endif
    ; ACK covers the entire one-segment send window.
    mov si, tcpGoal
    mov di, tcpSeq
    movsw
    movsw
%ifdef FULL155
%ifdef FULL170
    mov [ntSource], cx
    inc ah
    mov [tcpState], ah
    cmp ah, 8
%else
    inc ax
    mov [tcpState], al
    mov [ntSource], cx
    cmp al, 8
%endif
%else
    add byte [tcpState], 1
%ifdef NET142
    ; The complete ACK comparison consumed both words, leaving CX=0.
    mov [ntSource], cx
%endif
    cmp byte [tcpState], 8
%endif
    je short tcpForget
    call tcpTouch
%ifdef APP170H
    call fhLatchAck
%endif
    jmp short tcpReady
tcpOld:
    ; Send a cumulative ACK for duplicate or out-of-order segments.
    and al, 0x16
    cmp al, 0x10
    jne short tcpDrop
    ; Only states 2, 4 and 6 can acknowledge a stale segment.
%ifdef FULL170
    ; tcpKnown requires a nonzero state in AH, limited to 1..7.
    test ah, 1
%else
    mov al, [tcpState]
    sub al, 2
    cmp al, 4
    ja short tcpDrop
    and al, 1
%endif
    jne short tcpDrop
tcpJustAck:
    jmp near tcpOnlyAck
tcpForget:
    mov byte [tcpState], 0
%ifdef VIEW150
%ifdef FULL170
    ; vwClear also detaches an active text source.
    jmp near vwClear
%else
    call vwClear
%endif
%endif
%ifdef FULL170
tcpDrop:
%else
%ifdef NET142
    jmp near ntDetach
%endif
tcpDrop:
%endif
    ret

tcpClosing:
    ; The browser may answer the WebSocket close. Discard its contents.
    or al, al
    je short tcpTrailing
    inc cx
%ifdef NET142
    push cx
    call tcpForget
    pop cx
%else
    mov byte [tcpState], 0
%endif
%ifdef FULL170
tcpTrailing:
    jcxz tcpDrop
%else
tcpTrailing:
    or cx, cx
    je short tcpDrop
%endif
    mov di, tcpAck
    call tcpAdd
    jmp short tcpJustAck

tcpReady:
    mov cx, bp
    mov al, [lanBuf+47]
    and al, 1
%ifdef FULL170
    mov ah, [tcpState]
    cmp ah, 6
    jne short tcpNotLive
%else
    cmp byte [tcpState], 6
    jne short tcpNotLive
%endif
    jmp near tcpLiveInput
tcpBadEarly:
    jmp near tcpInvalid
tcpNotLive:
%ifdef FULL170
    cmp ah, 4
    je short tcpClosing
    or al, al
    jne short tcpBadEarly
    jcxz tcpDrop
%else
    cmp byte [tcpState], 4
    je short tcpClosing
    or al, al
    jne short tcpBadEarly
    or cx, cx
    je short tcpDrop
%endif
    mov di, [tcpUsed]
    add cx, di
    cmp cx, 1536
    ja short tcpBadEarly
    mov [tcpUsed], cx
    add di, tcpStore
    call tcpConsume
%ifdef FULL155
    sub di, 4
    cmp cx, 4
    jb short tcpJustAck
    mov ax, 0x0a0d
    cmp [di], ax
%ifdef APP181
    je short skHalfCR
    jmp near tcpIncomplete
skHalfCR:
%else
    jne short tcpIncomplete
%endif
    cmp [di+2], ax
%else
    sub di, 4
    cmp cx, 4
    jb short tcpJustAck
    cmp word [di], 0x0a0d
    jne short tcpIncomplete
    cmp word [di+2], 0x0a0d
%endif
%ifdef APP181
    je short skFullCR
    jmp near tcpIncomplete
skFullCR:
%else
    jne short tcpIncomplete
%endif
    mov si, tcpStore
    mov di, lanBuf+54
    call wsReply
%ifdef FULL170
    ; Empty or outside the retained reply area.
    dec cx
    cmp cx, 383
    ja short tcpInvalid
    inc cx
%else
    or cx, cx
    je short tcpInvalid
    cmp cx, 384
    ja short tcpInvalid
%endif
%ifdef FULL170
    mov al, [umMode]
    cmp dx, 2
    jne short tcpNotUpdate
    cmp al, 1
    jne short tcpInvalid
    inc ax
    mov [umMode], al
    jmp short tcpUpgrade
tcpNotUpdate:
    or al, al
    jne short tcpInvalid
%else
    cmp dx, 2
    jne short tcpNotUpdate
    cmp byte [umMode], 1
    jne short tcpInvalid
    mov byte [umMode], 2
    jmp short tcpUpgrade
tcpNotUpdate:
    cmp byte [umMode], 0
    jne short tcpInvalid
%endif
tcpUpgrade:
    mov [tcpUsed], cx
    mov si, lanBuf+54
    mov di, tcpStore
    rep movsb
    mov [tcpCtlUsed], cx
%ifdef FULL154
%ifdef FULL155
    cmp dx, 2
    je short vwAck
    jb short vwNotLive
tcpRegular:
%else
    cmp dx, 2
    je short vwAck
tcpRegular:
%endif
%else
    cmp dx, 2
    jne short tcpRegular
    jmp near tcpLiveSend
tcpRegular:
%endif
%ifdef FULL155
    sub dl, 3
    mov [rmDesk], dh
    mov [rkMode], dl
    mov byte [vwState], 1
vwAck:
    jmp near tcpLiveSend
vwNotLive:
%else
%ifdef VIEW150
    cmp dx, 3
%ifdef FULL153
    jb short vwNotLive
    sub dl, 3
%ifdef FULL154
    mov [rmDesk], dh
%endif
    mov [rkMode], dl
%else
    jne short vwNotLive
%endif
    ; The display endpoints share the initial WAIT state.
    mov byte [vwState], 1
%ifdef FULL154
vwAck:
%endif
    jmp near tcpLiveSend
vwNotLive:
%endif
%endif
%ifdef FULL170
    dec dx
    jne short tcpSingle
%else
    cmp dx, 1
    jne short tcpSingle
%endif
    jmp near tcpHeartbeat
tcpSingle:
%ifdef APP181
    cmp byte [skLive], 1
    jne short skNormalSingle
    jmp near skLast
skNormalSingle:
%endif
%ifdef APP170F
    call pfAbort
%endif
%ifdef FULL155
    call mcCancel
%endif
%ifdef FULL170
    mov al, 3
tcpSet:
    mov [tcpState], al
    jmp near tcpArm
%else
    mov byte [tcpState], 3
    jmp near tcpArm
%endif
tcpInvalid:
%ifdef APP181
    cmp byte [skLive], 1
    jne short skNormalInvalid
    jmp near skDrop
skNormalInvalid:
%endif
%ifdef APP170F
    cmp byte [pfSent], 0
    jne short pfQueueReset
%endif
%ifdef NET142
    call tcpForget
%else
    mov byte [tcpState], 0
%endif
    mov dl, 0x14
    jmp near tcpNoBody
tcpIncomplete:
    cmp cx, 1536
    jae short tcpInvalid
    jmp near tcpOnlyAck

%ifdef APP170F
pfQueueReset:
    ; Keep no access while the final reset awaits the next TX slot.
    call tcpForget
    mov byte [tcpState], 8
    ret
%endif
; Copy BP payload bytes from BX to DI and advance the peer sequence.
; Preserve the accumulated length in CX and the frame limit in DX.
tcpConsume:
    push cx
    mov si, bx
    mov cx, bp
    rep movsb
    push di
    mov di, tcpAck
    mov cx, bp
    call tcpAdd
    pop di
    pop cx
    ret

; Add CX to a big-endian sequence number at DI with full 32-bit wrap.
%ifdef FULL154
tcpAdd:
    ; CX is native, DI points to a 32-bit network-order sequence.
    add [di+3], cl
    adc [di+2], ch
    adc byte [di+1], 0
    adc byte [di], 0
tcpAdded:
    ret
%else
tcpAdd:
    mov ah, [di+2]
    mov al, [di+3]
    add ax, cx
    mov [di+2], ah
    mov [di+3], al
    jae short tcpAdded
    mov ah, [di]
    mov al, [di+1]
    inc ax
    mov [di], ah
    mov [di+1], al
tcpAdded:
    ret
%endif
%include "RECORDTIME.INC"
%ifdef FULL155
tcpPoll:
    ; The guard and 32-bit clock leave BX unchanged.
    mov bx, tcpState
%ifdef VIEW150
%ifdef FULL151
    cmp byte [bx], 8
%ifdef APP170F
    jne short pfCheckView
    cmp byte [pfSent], 0
    je short vwLastReset
    ret
pfCheckView:
%else
    je short vwLastReset
%endif
%endif
    cmp byte [vwState], 0
    je short vwClockOK
    call vwCheck
    jae short vwClockOK
%ifdef FULL151
    ; Revoke and wipe immediately. If a single segment was outstanding,
    ; the peer may have missed it or received it with its ACK still in
    ; flight. Send an empty reset at each boundary, one per idle call.
    cmp byte [bx], 5
    jne short vwReset
    call tcpInvalid
    mov byte [tcpState], 8
    ret
vwLastReset:
    mov si, tcpGoal
    mov di, tcpSeq
    movsw
    movsw
vwReset:
%endif
    jmp near tcpInvalid
vwClockOK:
%endif
%ifdef APP170F
    cmp byte [pfActive], 0
    je short pfNormalTCP
    jmp near pfService
pfNormalTCP:
%endif
    cmp byte [bx], 0
    je short tcpIdle
%ifdef NET142
%ifdef FULL170
    ; Active is either 0 or 1. Nonzero requires tdAccess exactly 1.
    mov ax, [ntActive]
    or al, al
    je short ntNormal
    cmp ah, 1
    jne short tcpExpire
ntNormal:
%else
    cmp byte [ntActive], 0
    je short ntNormal
    cmp byte [tdAccess], 1
    jne short tcpExpire
ntNormal:
%endif
%endif
%ifdef FULL154
    call vwAge
    jb short tcpExpire
%else
    call benchNow
    sub ax, [tcpTime]
    ; Expire a stale session even if a long DOS task has stalled the
    ; poller for a multiple of 65536 ticks.
    sbb dx, [tcpTime+2]
    jne short tcpExpire
    cmp ax, 182
    jae short tcpExpire
%endif
%ifdef APP170F
    ; Process local stop, expiry and cleanup even on a busy visit.
    ; Preserve retry clocks and LIVE until another send is possible.
    cmp byte [pfSent], 0
    jne short tcpIdle
%endif
    cmp byte [bx], 6
    jne short tcpTryAgain
%ifdef FULL170
    cmp byte [umMode], 2
    jae short tcpIdle
    cmp word [bx+1], 0
    jne short tcpIdle
%else
    cmp byte [umMode], 2
    jae short tcpIdle
%endif
%ifdef VIEW150
    cmp byte [vwState], 0
    je short vwStandard
    jmp near vwPoll
vwStandard:
%else
%ifdef NET142
    cmp byte [ntActive], 0
    je short ntHeartbeat
    cmp byte [txState], 0
    je short ntHeartbeat
    cmp word [bx+1], 0
    jne short tcpIdle
    jmp near ntPump
ntHeartbeat:
%endif
%endif
%ifdef FULL170
    cmp ax, 55
    jb short tcpIdle
    mov di, tcpStore
%else
    cmp ax, 55
    jb short tcpIdle
    cmp word [bx+1], 0
    jne short tcpIdle
    mov di, tcpStore
%endif
    jmp near tcpHeartbeat
tcpTryAgain:
    cmp ax, 36
    jb short tcpIdle
%ifdef FULL170
    test byte [bx], 1
    je short tcpIdle
    inc byte [bx+3]
    cmp byte [bx+3], 3
    ja short tcpExpire
%else
    mov al, [bx]
    and al, 1
    je short tcpIdle
    cmp byte [bx+3], 3
    jae short tcpExpire
    add byte [bx+3], 1
%endif
    call tcpTouch
    jmp short tcpReplay
tcpExpire:
%ifdef NET142
    jmp near tcpForget
%else
    mov byte [tcpState], 0
%endif
tcpIdle:
    ret
%else
tcpPoll:
%ifdef VIEW150
%ifdef FULL151
    cmp byte [tcpState], 8
    je short vwLastReset
%endif
    cmp byte [vwState], 0
    je short vwClockOK
    call vwCheck
    jae short vwClockOK
%ifdef FULL151
    ; Revoke and wipe immediately. If a single segment was outstanding,
    ; the peer may have missed it or received it with its ACK still in
    ; flight. Send an empty reset at each boundary, one per idle call.
    cmp byte [tcpState], 5
    jne short vwReset
    call tcpInvalid
    mov byte [tcpState], 8
    ret
vwLastReset:
    mov si, tcpGoal
    mov di, tcpSeq
    movsw
    movsw
vwReset:
%endif
    jmp near tcpInvalid
vwClockOK:
%endif
    cmp byte [tcpState], 0
    je short tcpIdle
%ifdef NET142
    cmp byte [ntActive], 0
    je short ntNormal
    cmp byte [tdAccess], 1
    jne short tcpExpire
ntNormal:
%endif
%ifdef FULL154
    call vwAge
    jb short tcpExpire
%else
    call benchNow
    sub ax, [tcpTime]
    ; Expire a stale session even if a long DOS task has stalled the
    ; poller for a multiple of 65536 ticks.
    sbb dx, [tcpTime+2]
    jne short tcpExpire
    cmp ax, 182
    jae short tcpExpire
%endif
    cmp byte [tcpState], 6
    jne short tcpTryAgain
    cmp byte [umMode], 2
    jae short tcpIdle
%ifdef VIEW150
    cmp byte [vwState], 0
    je short vwStandard
    jmp near vwPoll
vwStandard:
%else
%ifdef NET142
    cmp byte [ntActive], 0
    je short ntHeartbeat
    cmp byte [txState], 0
    je short ntHeartbeat
    cmp word [tcpCtlUsed], 0
    jne short tcpIdle
    jmp near ntPump
ntHeartbeat:
%endif
%endif
    cmp ax, 55
    jb short tcpIdle
    cmp word [tcpCtlUsed], 0
    jne short tcpIdle
    mov di, tcpStore
    jmp near tcpHeartbeat
tcpTryAgain:
    cmp ax, 36
    jb short tcpIdle
    mov al, [tcpState]
    and al, 1
    je short tcpIdle
    cmp byte [tcpRetries], 3
    jae short tcpExpire
    add byte [tcpRetries], 1
    call tcpTouch
    jmp short tcpReplay
tcpExpire:
%ifdef NET142
    jmp near tcpForget
%else
    mov byte [tcpState], 0
%endif
tcpIdle:
    ret

%endif
; Arm one segment, retaining the same sequence number on retransmits.
tcpArm:
    call tcpTouch
    mov byte [tcpRetries], 0
    mov si, tcpSeq
%ifdef FULL154
    mov di, tcpGoal
    push di
    movsw
    movsw
    pop di
%else
    mov di, tcpGoal
    movsw
    movsw
    mov di, tcpGoal
%endif
    mov cx, [tcpUsed]
    cmp byte [tcpState], 5
    je short tcpNoFin
    inc cx
tcpNoFin:
    call tcpAdd
tcpReplay:
%ifdef VIEW150
    ; A pending row is immutable, but permission may already have ended.
    cmp word [ntSource], 0
    je short vwSendClear
    call vwSafe
    jae short vwSendClear
    jmp near tcpInvalid
vwSendClear:
%endif
%ifdef FULL155
    mov al, [tcpState]
    mov dl, 0x12
    cmp al, 1
    je short tcpNoBody
    mov dl, 0x19
    cmp al, 5
%else
    mov dl, 0x12
    cmp byte [tcpState], 1
    je short tcpNoBody
    mov dl, 0x19
    cmp byte [tcpState], 5
%endif
    jne short tcpReplyLength
    mov dl, 0x18
tcpReplyLength:
    mov cx, [tcpUsed]
    jmp short tcpEmit
tcpOnlyAck:
    mov dl, 0x10
tcpNoBody:
    xor cx, cx
tcpEmit:
    mov si, tcpPeer
    mov di, lanBuf+6
    movsw
    movsw
    movsw
    add di, 14
    movsw
    movsw
%ifdef FULL170
    ; SI now points at tcpPort.
    push si
    mov si, lanIP
    movsw
    movsw
    pop si
    mov ax, 0x961f
    stosw
    movsw
%else
    mov si, lanIP
    movsw
    movsw
    mov ax, 0x961f
    stosw
    mov ax, [tcpPort]
    stosw
%endif
    mov si, tcpSeq
    movsw
    movsw
    movsw
    movsw
    mov al, 0x50
    mov ah, dl
    stosw
%ifdef FULL155
    mov ax, 1536
    sub ax, [tcpUsed]
%ifdef FULL170
    xchg al, ah
    stosw
%else
    mov [di], ah
    inc di
    stosb
%endif
%else
    mov dx, 1536
    sub dx, [tcpUsed]
    mov al, dh
    mov ah, dl
    stosw
%endif
    xor ax, ax
    stosw
    stosw
    push cx
%ifdef NET142
    mov si, [ntSource]
    or si, si
    jne short ntCopy
%endif
    mov si, tcpStore
ntCopy:
    rep movsb
    pop cx
    add cx, 20
    push cx
    call tcpSum
    mov [lanBuf+50], ax
    pop cx
    mov al, 6
    jmp near lanSendIP

; The sum of the source and destination addresses is order independent.
tcpSum:
    mov si, lanBuf+22
    mov word [si], 0x0600
    mov [si+2], ch
    mov [si+3], cl
    add cx, 12
    jmp near lanChecksum

; The first heartbeat follows the HTTP upgrade and inventory. Further
; frames reuse the same bytes after the previous one has been ACKed.
tcpHeartbeat:
    mov si, tcpStamp
    movsw
    movsw
    movsw
    movsw
    ; Use the same atomic 32-bit timer sample as DHCP and diagnostics.
    call benchNow
    push ax
%ifdef FULL170
    xchg ax, dx
    call hexword
    pop ax
%else
    mov ax, dx
    call hexword
    pop ax
%endif
    call tcpField
    mov ax, [pktGot]
    call tcpField
    mov ax, [pktSent]
    call tcpField
    mov ax, [residentCount]
    call hexword
    mov ax, 0x0a0d
    stosw
    sub di, tcpStore
    mov [tcpUsed], di
tcpLiveSend:
%ifdef APP181
    cmp byte [skLive], 1
    jne short skNormalSend
    jmp near skSend
skNormalSend:
%endif
%ifdef FULL170
    mov al, 5
    jmp near tcpSet
%else
    mov byte [tcpState], 5
    jmp near tcpArm
%endif
tcpField:
    call hexword
    mov al, 124
    stosb
    ret
tcpStamp:
    db 0x81,31,'@LV06|'

; One masked, final WebSocket frame, even across TCP segments.
; Only approved /keys and /desk sessions can submit a keyboard word.
; Bytes 384..514 in the existing HTTP buffer hold the partial frame.
%ifdef FULL170
tcpLiveInput:
    mov dx, 131
    cmp byte [umMode], 2
    jb short tcpMonitorInput
    or al, al
    jne short tcpMalformed
    jcxz tcpLiveDone
    cmp byte [umMode], 2
    jne short tcpMalformed
    mov dx, 520
tcpMonitorInput:
    or cx, cx
    jne short tcpAccumulate
    or al, al
    jne short tcpPeerFin
tcpLiveDone:
    ret
tcpPeerFin:
    mov word [tcpUsed], 0
    jmp near tcpFinish
%else
tcpLiveInput:
    cmp byte [umMode], 2
    jb short tcpMonitorInput
    or al, al
    jne short tcpMalformed
    or cx, cx
    je short tcpLiveDone
    cmp byte [umMode], 2
    jne short tcpMalformed
    mov dx, 520
    jmp short tcpAccumulate
tcpMonitorInput:
    mov dx, 131
    or cx, cx
    jne short tcpAccumulate
    or al, al
    jne short tcpPeerFin
tcpLiveDone:
    ret
tcpPeerFin:
    mov word [tcpUsed], 0
    jmp near tcpFinish
%endif
tcpMalformed:
    jmp near tcpInvalid
; Both binary updates and read-only control frames accumulate at +384.
; DX is the protocol-specific frame limit selected before the copy.
tcpAccumulate:
    mov di, [tcpCtlUsed]
    add cx, di
    cmp cx, dx
    ja short tcpMalformed
    mov [tcpCtlUsed], cx
%ifdef FULL155
    add di, tcpStore+384
    call tcpConsume
    mov bx, tcpStore+384
    ; Only 131 and 520 are possible here.
    cmp dh, 2
%else
    add di, tcpStore+384
    call tcpConsume
    mov bx, tcpStore+384
    cmp dx, 520
%endif
    jne short tcpControl
    jmp near tcpUpdate
tcpControl:
    cmp cx, 2
    jb short tcpPartial
%ifdef FULL155
    ; CX is bounded to 131 here, so a byte count suffices. CH stays 0.
    mov ax, [bx]
    sub ah, 128
    cmp ah, 125
    ja short tcpMalformed
    sub cl, 6
    jb short tcpPartial
    cmp cl, ah
    ja short tcpMalformed
    jb short tcpPartial
    mov word [tcpCtlUsed], 0
    cmp al, 0x88
    je short tcpClose
%ifdef FULL170
    test byte [lanBuf+47], 1
    jne short tcpPeerFin
%else
    mov ah, [lanBuf+47]
    and ah, 1
    jne short tcpPeerFin
%endif
    cmp al, 0x89
    je short tcpPing
    cmp al, 0x8a
    je short tcpControlAck
    cmp al, 0x82
    jne short tcpUnsupported
%ifdef APP170G
    jmp near vgReceive
%else
    jmp near rkReceive
%endif
%else
    mov al, [bx+1]
    sub al, 128
    cmp al, 125
    ja short tcpMalformed
    xor ah, ah
    mov dx, cx
    mov cx, ax
    add ax, 6
    cmp ax, dx
    jb short tcpMalformed
    ja short tcpPartial
    mov word [tcpCtlUsed], 0
    cmp byte [bx], 0x88
    je short tcpClose
    mov al, [lanBuf+47]
    and al, 1
    jne short tcpPeerFin
    cmp byte [bx], 0x89
    je short tcpPing
    cmp byte [bx], 0x8a
    je short tcpControlAck
%ifdef FULL153
    cmp byte [bx], 0x82
    jne short tcpUnsupported
    jmp near rkReceive
%endif
%endif
%ifdef FULL154
%else
    ; Any client data ends the read-only session.
    jmp short tcpUnsupported
%endif
tcpPartial:
    mov al, [lanBuf+47]
    and al, 1
    jne short tcpMalformed
tcpControlAck:
    jmp near tcpOnlyAck
tcpClose:
    cmp cx, 1
    je short tcpMalformed
    mov ax, 0xe803
    jmp short tcpCloseCode
tcpUnsupported:
    mov ax, 0xeb03
tcpCloseCode:
%ifdef FULL170
    mov [tcpStore+2], ax
    mov ax, 0x0288
    mov [tcpStore], ax
    mov word [tcpUsed], 4
    test byte [lanBuf+47], 1
%else
    mov word [tcpStore], 0x0288
    mov [tcpStore+2], ax
    mov word [tcpUsed], 4
    mov al, [lanBuf+47]
    and al, 1
%endif
    jne short tcpFinish
    jmp near tcpSingle
tcpFinish:
%ifdef APP170F
    call pfAbort
%endif
%ifdef FULL155
    call mcCancel
%endif
    mov di, tcpAck
    mov cx, 1
    call tcpAdd
%ifdef FULL170
    mov al, 7
    jmp near tcpSet
%else
    mov byte [tcpState], 7
    jmp near tcpArm
%endif
%ifdef FULL155
tcpPing:
    mov di, tcpStore
    mov al, 0x8a
    mov ah, cl
    stosw
%ifdef FULL170
    inc cx
    inc cx
    mov [tcpUsed], cx
%else
    mov ax, cx
    inc ax
    inc ax
    mov [tcpUsed], ax
%endif
    ; Safe to round up inside the 1536-byte store. Only the exact
    ; payload is transmitted and the final scratch bytes stay private.
    mov si, tcpStore+390
    sub bx, 2
%ifdef FULL170
    ; CX already counts the two-byte outgoing header.
    inc cx
    shr cx, 1
    shr cx, 1
    je short tcpPong
%else
    add cx, 3
    shr cx, 1
    shr cx, 1
    je short tcpPong
%endif
    call umUnmask
%else
tcpPing:
    mov di, tcpStore
    mov al, 0x8a
    mov ah, cl
    stosw
    mov ax, cx
    add ax, 2
    mov [tcpUsed], ax
    add bx, 2
    mov si, bx
    add si, 4
    mov dx, si
    or cx, cx
    je short tcpPong
tcpUnmask:
    lodsb
    xor al, [bx]
    stosb
    inc bx
    cmp bx, dx
    jb short tcpNoWrap
    sub bx, 4
tcpNoWrap:
    loop tcpUnmask
%endif
tcpPong:
    jmp near tcpLiveSend

%ifdef APP170G
%include "INORDER.INC"
%endif

tcpState:
    db 0
tcpCtlUsed:
    dw 0
tcpRetries:
    db 0
tcpTime:
    dw 0,0
tcpNonce:
    dw 0
tcpUsed:
    dw 0
tcpPeer:
    times 10 db 0
tcpPort:
    dw 0
tcpIsn:
    dw 0,0
tcpSeq:
    dw 0,0
tcpAck:
    dw 0,0
tcpGoal:
    dw 0,0

%include "UMTCP.INC"
