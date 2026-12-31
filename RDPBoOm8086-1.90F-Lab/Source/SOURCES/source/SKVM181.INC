; Serial text console, 8086 only. Called on the existing, serialized stack.
; skArmed reserves a dedicated wired UART. skLive owns the common viewer.
; Never synthesize an Ethernet packet or expose a command interpreter.
; Each direction has its own ordered sequence. An input is never replayed.
skSession:
    dw 0
skPrevious:
    dw 0,0
skSeen:
    db 0
skOut:
    dw 0
skIn:
    dw 0
skInHi:
    dw 0
skRetryAt:
    dw 0
skBarrier:
    db 0
skLastFault:
    db 0
skLastLine:
    db 0
skStatusLine:
    db 'COM status '
skStateDigit:
    db '0 (0 off / 1 listening / 2 session / 3 fault). Last fault '
skFaultText:
    db '00 LSR '
skLineText:
    db '00',13,10,'FIFO mode '
skFifoText:
    db '---',13,10,0
skPending:
    db 'COM data pending. Dedicated port only. ECHO SCLR>RDPINFO',13,10,0
skStatusOn:
    db 'COM listening. ECHO SOFF>RDPINFO to release.',13,10,0
skStatusOff:
    db 'COM released.',13,10,0
skStatusFail:
    db 'COM unavailable. Check COM/IRQ and driver options.',13,10,0

; Four-letter local commands. No remote packet can execute this entry.
; Driver entry protects this call against the timer and foreground pump.
skLocal:
%ifdef APP190
    call tmLocal
    jae short trOld
    ret
trOld:
    ; tmLocal leaves both case-folded words intact on a miss.
%else
    mov ax, [bx]
    and ax, 0xdfdf
    mov dx, [bx+2]
    and dx, 0xdfdf
%endif
    cmp ax, 0x5353
    jne short skSelect
    cmp dx, 0x4154
    jne short skOther
    jmp near skLocalState
skSelect:
    cmp ax, 0x4353
    jne short skNotArm
    cmp dx, 0x4d4f
    je short skArm
    cmp dx, 0x524c
    jne short skOther
    ; SCLR: explicit local discard and arm. Never allowed on a live port.
    mov byte [uDrain], 1
    jmp short skManualArm
skNotArm:
    cmp ax, 0x4f53
    jne short skNotOff
    cmp dx, 0x4646
    je short skDisarm
skNotOff:
%ifdef APP190
%else
    cmp byte [skArmed], 1
    jne short skOther
%endif
    cmp ax, 0x5453
    jne short skOther
    cmp dx, 0x504f
    jne short skOther
%ifdef APP190
    ; STOP cancels a pending listener even while the LAN viewer is active.
    mov byte [skBootWait], 0
    cmp byte [skArmed], 1
    jne short skOther
%endif
    cmp byte [skLive], 0
    jne short skDisarm
    cmp byte [vwState], 0
    je short skDisarm
skOther:
    clc
    ret
skDisarm:
%ifdef APP190
    mov byte [skBootWait], 0
%endif
    cmp byte [skArmed], 0
    je short skAlreadyOff
    cmp byte [idleLock], 0
    jne short skLocalBusy
    push cs
    pop es
    call skRelease
    jb short skLocalBusy
skAlreadyOff:
    mov si, skStatusOff
    jmp near skLocalPrint
skArm:
    cmp byte [skArmed], 0
    je short skManualArm
    jmp near skLocalState
skLocalBusy:
    mov si, skStatusFail
    cmp byte [uReason], 2
    jne short skPrintFail
    mov si, skIRQBusy
skPrintFail:
    jmp near skLocalPrint
skManualArm:
%ifdef APP190
    mov byte [skBootWait], 0
%endif
    mov byte [uStale], 0
    call skTryArm
    mov byte [uDrain], 0
    jae short skManualOK
    cmp byte [uStale], 1
    jne short skLocalBusy
    mov si, skPending
    jmp near skLocalPrint
skManualOK:
    mov si, skStatusOn
skLocalPrint:
    mov word [nbyte], 0
    push si
    mov ah, 15
    int 0x10
    pop si
    mov bl, 7
    call ipPrint
    stc
    ret

; Tests shared by the admission, loan and startup paths.
skBusyIO:
    mov al, [tcpState]
    or al, [umMode]
    ret
%ifdef APP190
skModeBlocksCOM:
    mov al, [trMode]
    cmp al, 3
    je short skModeResult
    cmp al, 5
skModeResult:
    ret
%endif

; Shared timer/manual admission. Caller has explicitly dedicated COM+IRQ.
; No mouse-driver invocation: that API is not safe in arbitrary contexts.
; CF=1 leaves the existing serial and LAN state unchanged.
skTryArm:
%ifdef APP190
    call skModeBlocksCOM
    jne short trArmAllowed
trDenied:
    mov byte [uReason], 1
    stc
    ret
trArmAllowed:
    cmp byte [idleLock], 0
    jne short trDenied
skLockedArm:
%endif
    mov byte [uReason], 2
    cmp byte [skMouseConflict], 0
    jne short skTryFail
    dec byte [uReason]
%ifdef APP190
%else
    cmp byte [idleLock], 0
    jne short skTryFail
%endif
    call skBusyIO
    or al, [skArmed]
    jne short skTryFail
    cmp byte [wsKeyText], 0
    je short skTryFail
    cmp word [ltOld+2], 0
    je short skTryFail
    cmp word [ltPrior+2], 0
    je short skTryFail
    ; A canonical BIOS address belongs to exactly one supported port.
    ; COM1 and COM2 are 03F8 and 02F8 respectively. Check the full
    ; logical index before forming the matching high address byte.
    mov ax, [uart]
    dec ax
    cmp ax, 1
    ja short skTryFail
    mov ah, al
    xor ah, 3
    mov al, 0xf8
    cmp ax, [serialBase]
    jne short skTryFail
skArmPort:
    push es
    push cs
    pop es
    call slReset
    call uOpen
    pop es
    jb short skTryFail
    mov byte [skArmed], 1
%ifdef APP190
%ifdef COM190
%else
    mov byte [tmLoaned], 0
%endif
%endif
    ret
skTryFail:
    stc
    ret
skIRQBusy:
    db 'COM IRQ in use. Select a dedicated COM/IRQ.',13,10,0
; Local cancellation and UART faults take priority over all further work.
skRelease:
    call skDrop
    call uClose
    jb short skReleaseFail
    mov byte [skArmed], 0
skReleaseFail:
    ret
skDrop:
    push cs
    pop es
    cld
    cmp byte [skLive], 1
    jne short skReset
    ; No queued byte may survive a serial session. Do not touch PIC
    ; or UART registers on a vector conflict. Hardware may still drain
    ; one character, so skHello checks uIdle before the next grant.
    pushf
    cli
    call skDrainQueues
    popf
    call tcpForget
    xor ax, ax
    mov [tcpCtlUsed], ax
    mov [tcpUsed], ax
    mov [skLive], al
    mov ax, 0x414c
    mov dl, 78
    call skCaption
skReset:
    jmp near slReset

; Set the same three-letter transport name on both local notices.
skCaption:
    mov [puTitle+10], ax
    mov [puTitle+12], dl
    mov [mtNotice+3], ax
    mov [mtNotice+5], dl
    ret

; Ring producers are stopped by CLI in both callers.
skDrainQueues:
    mov al, [uTxHead]
    mov [uTxTail], al
    mov al, [uRxHead]
    mov [uRxTail], al
    ret

; The adjacent status bytes are also read separately by SSTA.
skRemember:
    ; uLine follows uFault, as skLastLine follows skLastFault.
    mov ax, [uFault]
    mov [skLastFault], ax
    ret

; Selected by both IRQ0 (bounded video, no BIOS calls) and safe INT 16h
; foreground status visits (keyboard and mouse). Caller owns idleLock.
skVisit:
%ifdef APP190
    test byte [uFault], 8
    je short skVisitOwned
    ; DLAB can be reported by the IRQ or transmitter *before* skVisit.
    ; Revoke a live grant even then. Never call uClose from quarantine.
    call skRemember
    cmp byte [skLive], 0
%ifdef APP190
    jne short skDrop
%else
    je short skHeld
    jmp near skDrop
%endif
skHeld:
    ret
skVisitOwned:
%endif
    cmp byte [uActive], 1
    jne short skFault
    call skOwn
    jb short skLostVector
    cmp byte [uFault], 0
    je short skVisitOK
    jmp near skRxFault
skLostVector:
    mov word [skLastFault], 8
%ifdef APP190
    or byte [uFault], 8
    jmp near skDrop
%else
    jmp short skFault
%endif
skVisitOK:
    cmp byte [skLive], 1
    jne short skListen
    call vwCheck
    jb short skFault
    call vwAge
    jb short skTimedOut
    mov byte [pfSent], 0
    call slPump
    call slRead
    ; Preserve CF across the mandatory malformed check, including when
    ; a complete frame followed a corrupt one in the same read budget.
    sbb ax, ax
    cmp byte [slMalformed], 0
    jne short skTimedOut
    or ax, ax
    jne short skAdvance
    call skRecord
    call slErase
skAdvance:
    cmp byte [skLive], 1
    jne short skReturn
    cmp byte [tcpState], 6
    je short skAdvanced
    jmp near skRetry
skAdvanced:
    cmp byte [pfActive], 0
    je short skView
    jmp near pfService
skView:
    jmp near skSchedule
skTimedOut:
    jmp near skDrop
skFault:
    jmp near skRelease
skListen:
    call skIdleRead
    jb short skReturn
    call skHello
    jmp near slErase
skReturn:
    ret

; One locally approved connection across both transports. The old DOS
; maintenance path remains unavailable until SOFF releases the IRQ.
skHello:
    cmp byte [slKind], 1
    jne short skReturn
    cmp word [slLen], 32
    jne short skReturn
    cmp word [slHi], 0
    jne short skReturn
    call skBusyIO
    or al, [vwState]
    jne short skReturn
    cmp byte [wsKeyText], 0
    je short skReturn
    call uIdle
    jb short skReturn
    mov si, slData
    mov di, wsKeyText
    mov cx, 16
    repe cmpsw
    jne short skReturn
    ; Discard a duplicate request even if its original session has
    ; already ended. Reconnection requires a newly selected session.
    cmp byte [skSeen], 0
    je short skNew
    mov ax, [slSeq]
    cmp ax, [skSession]
    jne short skNew
    mov si, slSid
    mov di, skPrevious
    cmpsw
    jne short skNew
    cmpsw
    je short skReturn
skNew:
    mov byte [skSeen], 1
    mov si, slSid
    mov di, skPrevious
    movsw
    movsw
    mov si, slSid
    mov di, slTxSid
    movsw
    movsw
    xor ax, ax
    mov [skBarrier], al
    mov [skInHi], ax
    mov [slTxHi], ax
    mov ax, [slSeq]
    mov [skSession], ax
    mov [skOut], ax
    add ax, 1
    adc word [skInHi], 0
    mov [skIn], ax
    mov ax, 0x4f43
    mov dl, 77
    call skCaption
    xor ax, ax
    mov [tcpCtlUsed], ax
    mov [ntSource], ax
    mov [pfSent], al
    mov [vwApproved], ax
    inc ax
    mov [skLive], al
    mov [vwState], ax
    mov [rkMode], ax
    mov [fvCadence], ax
    mov byte [rmDesk], 3
    ; No serial record may overlap the input workspace at tcpStore+384.
    ; Keep an 80-column row and its header in one record at 9600 bps.
    ; At higher speeds two rows can share a single acknowledgement.
    mov ax, 352
    cmp byte [serialMode], 25
    jne short skWindow
    mov ax, 196
skWindow:
    mov [vwWindow], ax
    mov si, vwWait
    mov cx, 6
    jmp near vwStatus

; Ignore records from another connection without touching the live clock.
; A current ACK releases exactly one immutable fragment. A delayed copy
; cannot release the next one, even when the low sequence word wraps.
skRecord:
    mov si, slSid
    mov di, slTxSid
    cmpsw
    jne short skIgnore
    cmpsw
    jne short skIgnore
    mov dx, [slSeq]
    mov cx, [slLen]
    mov al, [slKind]
    cmp al, 1
    je short skIgnore
    cmp al, 3
%ifdef APP190
    je short skInput
%else
    jne short skControl
    jmp near skInput
%endif
skControl:
    or cx, cx
    jne short skInvalid
    cmp al, 4
    jne short skAck
    cmp dx, [skSession]
    jne short skIgnore
    cmp word [slHi], 0
    jne short skIgnore
skInvalid:
    jmp near skDrop
skIgnore:
    ret
skAck:
    cmp al, 2
    jne short skInvalid
    mov ax, [slHi]
    sub dx, [skOut]
    sbb ax, [slTxHi]
    test ah, 128
    jne short skIgnore
    or ax, dx
    jne short skInvalid
    ; A delayed ACK can overlap retransmission. Finish that record
    ; intact and wait for the duplicate ACK before freeing the buffer.
    cmp byte [slBusy], 0
    jne short skIgnore
    call uIdle
    jb short skIgnore
    cmp byte [tcpState], 5
    jne short skInvalid
    add word [skOut], 1
    adc word [slTxHi], 0
    mov byte [tcpState], 6
    mov word [ntSource], 0
    call tcpTouch
    call fhLatchAck
    cmp byte [skBarrier], 0
    je short skIgnore
    mov byte [skBarrier], 0
    mov word [slData], 65535
    mov cx, 2
    jmp near skStage
skInput:
    mov ax, [slHi]
    sub dx, [skIn]
    sbb ax, [skInHi]
    test ah, 128
    jne short skInputOld
    or ax, dx
    jne short skBad
    cmp byte [vwApproved], 1
    jne short skBad
    cmp cx, 2
    je short skInputSize
    cmp cx, 8
    jne short skBad
skInputSize:
    add word [skIn], 1
    adc word [skInHi], 0
    ; Only the resume barrier may need to reply immediately when its
    ; preceding lock ACK is late. No user action is ever replayed.
    cmp byte [rkMode], 3
    jne short skStage
    cmp byte [tcpState], 6
    je short skStage
    cmp cx, 2
    jne short skInputOld
    cmp word [slData], 65535
    jne short skInputOld
    mov byte [skBarrier], 1
skInputOld:
    ret
skBad:
    jmp near skDrop
skStage:
    ; Reuse the validated LAN input decoder with a zero XOR mask in
    ; its private receive area. No fake TCP connection or packet callbacks.
    mov bx, tcpStore+384
    xor ax, ax
    mov di, tcpStore+386
    stosw
    stosw
    push di
    mov si, slData
    push cx
    rep movsb
    pop cx
    call vgReceive
    pop di
    xor ax, ax
    mov cx, 4
    rep stosw
    ret

; Existing unmasked server fragments already provide text message types,
; FIN and row boundaries. Preserve ntSource and tcpStore until exact ACK.
; Future snapshot records have distinct reserved kinds 90h..9Fh.
skLast:
    call skSend
    cmp byte [skLive], 0
    je short skSent
    mov byte [tcpState], 3
skSent:
    ret
skSend:
    mov cx, [tcpUsed]
    cmp cx, 352
    ja short skSendBad
    mov al, 0x81
    mov si, [ntSource]
    or si, si
    je short skPayload
    ; Only the borrowed video source may use compression. The header,
    ; payload and sequence remain fixed until acknowledgement.
    call skCompress
    jmp short skBegin
skPayload:
    mov si, tcpStore
    ; A reply between two screen fragments is an independent record.
    ; Never expose it as a continuation of the pending video message.
    cmp byte [txState], 2
    jne short skBegin
    cmp word [si], 0x0281
    je short skReceipt
    cmp word [si], 0x0682
    jne short skBegin
skReceipt:
    inc al
skBegin:
    mov dx, [skOut]
    mov word [skRetryAt], 24
    call slStart
    jb short skSendBad
    mov byte [tcpState], 5
    call tcpTouch
    jmp near slPump
skSendBad:
    jmp near skDrop

; Serve one outstanding request at an acknowledged fragment boundary.
; The assembly video sender has finished hashing the previous fragment
; and no longer needs its payload. Keep the RT checksum and row cursor.
; Never run BIOS input calls from an IRQ. Original age limits still apply.
skSchedule:
    call vwAge
    jb short skTimeoutHere
    cmp word [rkWord], 0
    je short skNormal
    cmp byte [rkMode], 2
    jne short skNormal
    cmp byte [txState], 2
    jne short skNormal
    cmp byte [ltIRQ], 0
    jne short skWaitKey
    call rkPoll
    jb short skScheduleEnd
    call vwAge
    jb short skTimeoutHere
skNormal:
    jmp near vwPoll
skWaitKey:
    ; Give safe foreground service the next turn before transmitting
    ; another row. A missing foreground never extends an input deadline.
    call mcAge
    jb short skScheduleEnd
    call exExpire
    jb short skScheduleEnd
    call vwAge
    jae short skNormal
skTimeoutHere:
    jmp near skDrop
skScheduleEnd:
    ret

; A borrowed IRQ is no longer ours if another handler took the vector.
; Do not re-install over it. uClose will leave its UART and PIC intact.
skOwn:
    push es
    call uOwner
    pop es
    ret

; While listening, discard a partial HELLO after a two-second gap.
; skIn is free until a complete authenticated record arrives.
skIdleRead:
    cmp byte [slRxState], 0
    je short skIdleBytes
    mov ax, [lanTicks]
    sub ax, [skIn]
    cmp ax, 36
    jb short skIdleBytes
    call slReset
skIdleBytes:
    mov ax, [uRxHead]
    cmp al, ah
    je short skIdleDone
    mov ax, [lanTicks]
    mov [skIn], ax
    call slRead
    mov byte [slMalformed], 0
    ret
skIdleDone:
    stc
    ret

; Retransmit only the retained driver-to-PC record, without touching
; the viewer deadline or re-executing any action. Up to three retries.
skRetry:
    mov al, [tcpState]
    cmp al, 5
    je short skRetryCheck
    cmp al, 3
    jne short skRetryEnd
skRetryCheck:
    cmp byte [slBusy], 0
    jne short skRetryEnd
    cmp word [skRetryAt], 120
    jae short skRetryEnd
    call vwAge
    jb short skRetryEnd
    cmp ax, [skRetryAt]
    jb short skRetryEnd
    call uIdle
    jb short skRetryEnd
    add word [skRetryAt], 36
    call slRewind
    jmp near slPump
skRetryEnd:
    ret

; Pack pairs with a common high byte (usually the text attribute).
; The high bit in the count marks an identical repeated pair. Space
; is borrowed from the TCP workspace, after the serial receive slot
; and before the row detector. Worst case 352 / 2 * 3 = 528 bytes.
skCompress:
    cmp cx, 12
    jb short skRaw
    test cl, 1
    jne short skRaw
    push si
    push cx
    push bp
    mov di, tcpStore+416
    shr cx, 1
skGroup:
    mov bp, di
    inc di
    lodsw
    mov dx, ax
    xchg al, ah
    stosw
    mov bx, 0x8000
    dec cx
    je short skFinishGroup
skRun:
    cmp dh, [si+1]
    jne short skFinishGroup
    lodsw
    stosb
    cmp dl, al
    je short skAnother
    xor bh, bh
skAnother:
    inc bl
    dec cx
    je short skFinishGroup
    cmp bl, 127
    jb short skRun
skFinishGroup:
    or bh, bh
    je short skLiteral
    xor bh, bh
    sub di, bx
    or bl, 128
skLiteral:
    ; BP defaults to SS, so address the record explicitly via CS.
    mov [cs:bp], bl
    or cx, cx
    jne short skGroup
    mov ax, di
    sub ax, tcpStore+416
    pop bp
    pop cx
    pop si
    cmp ax, cx
    jae short skUseRaw
    mov cx, ax
    mov si, tcpStore+416
    mov al, 0x83
    ret
skUseRaw:
    mov al, 0x81
skRaw:
    ret

; A valid foreground INT 33h/0024h report can identify a known IRQ
; conflict. Never call a mouse driver from the timer or INIT. Do not
; treat unknown mouse types or a missing report as proof of ownership.
skMouseConflict:
    db 0
skMouseGuard:
    cmp byte [skArmed], 1
    jne short skMouseOK
    mov al, cl
    sub al, 3
    cmp al, 1
    ja short skMouseOK
    add al, 11
    xor ah, ah
    shl ax, 1
    shl ax, 1
    cmp ax, [uVec]
    jne short skMouseOK
    mov byte [skMouseConflict], 1
    mov word [skLastFault], 16
    cmp byte [skLive], 1
    jne short skMouseLAN
    call skRelease
    stc
    ret
skMouseLAN:
    ; Do not discard the LAN viewer. Its next serialized timer visit
    ; will release the idle listener after the mouse call has returned.
    or byte [uFault], 16
skMouseOK:
    clc
    ret

; An RX error invalidates consent and all partial frames, not ownership.
; Keep the IRQ and listener only on a dedicated port with our vector.
; Hardware, mouse and local stop conditions always win over recovery.
skRxFault:
    pushf
    cli
    call skRemember
    test al, 0xfc
    jne short skHardFault
    cmp byte [skLive], 1
    jne short skRxReset
    cmp byte [vwStop], 0
    jne short skHardFault
skRxReset:
    ; If an overrun coincided with THRE, IIR may have acknowledged the
    ; only TX edge. Re-arm RX + line status, so uPut restarts TX (5 -> 7).
    ; Recheck ownership under CLI and never touch IER with DLAB set.
    call skOwn
    jb short skHardFault
    mov dx, [uBase]
    add dx, 3
    in al, dx
    test al, 0x80
    jne short skHardFault
    dec dx
    dec dx
    mov al, 5
    out dx, al
    call skDrainQueues
    mov word [uFault], 0
    popf
    jmp near skDrop
skHardFault:
    popf
    jmp near skRelease


; SSTA: no UART access. Last fault survives recovery and re-arming.
skLocalState:
%ifdef APP190
    cmp byte [skBootWait], 0
    je short skKnown
    mov si, skWaitText
    jmp near skLocalPrint
skKnown:
%endif
    mov al, [skArmed]
    add al, [skLive]
    cmp byte [skArmed], 0
    je short skStatePrint
    cmp byte [uFault], 0
    je short skStatePrint
    mov al, 3
skStatePrint:
    add al, 48
    mov [skStateDigit], al
    mov di, skFaultText
    mov al, [skLastFault]
    call hexbyte
    mov di, skLineText
    mov al, [skLastLine]
    call hexbyte
    mov ax, 0x2d2d
    mov dl, 45
    cmp byte [uActive], 0
    je short skModeKnown
    mov ax, 0x464f
    mov dl, 70
    cmp byte [uFifo], 0xc0
    jne short skModeKnown
    mov ah, 78
    mov dl, 32
skModeKnown:
    mov [skFifoText], ax
    mov [skFifoText+2], dl
    mov si, skStatusLine
    jmp near skLocalPrint
