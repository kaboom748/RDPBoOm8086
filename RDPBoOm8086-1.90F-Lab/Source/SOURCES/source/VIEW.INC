; /view is read-only. Full 1.53 adds a separate /keys grant.
; The prompt runs synchronously in the foreground only.
; DS = ES = CS. No DOS file calls.
; State 1 waits for ACK of WAIT, 2 for ACK of READY, 3 shares text,
; 4 pauses capture while the current page is unknown or in graphics.
vwState:
    db 0
vwStop:
    db 0
vwSample:
    dw 0
vwWindow:
    dw 0
vwWait:
    db 0x81,4,'WAIT'
vwReady:
    db 0x81,5,'READY'
vwLive:
    db 0x81,4,'LIVE'
vwPing:
    db 0x89,0
; A cancelled RT message has odd length. Finish it before PAUSE.
vwPartial:
    db 128,1,0
vwPaused:
    db 0x81,5,'PAUSE'
vwDenied:
    db 0x81,6,'DENIED',0x88,2,3,0xe8

; Ctrl plus both Shift keys. Only the three modifier flags are tested.
; This interrupt-safe latch cannot issue a grant or consume a key.
vwModifiers:
%ifdef OPT190F
    call rbStopChord
%else
    mov ax, 0x40
    mov es, ax
    mov al, [es:23]
    and al, 7
    cmp al, 7
%endif
    jne short vwModDone
    mov byte [cs:vwStop], 1
%ifdef FULL155
    ; mcTimer runs even when no local stop chord is down.
vwModDone:
    jmp near mcTimer
%else
vwModDone:
    ret
%endif
vwAge:
%ifdef APP170F
    ; The fully acknowledged prompt has its own fixed 546-tick deadline.
    ; Never relax the retry clock for an outstanding TCP segment.
    cmp byte [pfActive], 0
    je short pfNormalAge
    cmp byte [tcpState], 6
    jne short pfNormalAge
    xor ax, ax
    ret
pfNormalAge:
%endif
    call benchNow
    sub ax, [tcpTime]
    sbb dx, [tcpTime+2]
    jne short vwExpired
    cmp ax, 182
    jae short vwExpired
    clc
    ret
vwCheck:
%ifdef APP170F
    cmp byte [vwState], 1
%else
    cmp byte [vwState], 2
%endif
    jb short vwLatch
    push es
    call vwModifiers
    pop es
vwLatch:
%ifdef FULL155
    cmp byte [vwStop], 0
    jne short vwExpired
    ret
%else
    cmp byte [vwStop], 0
    jne short vwExpired
    clc
    ret
%endif
vwExpired:
    stc
    ret
vwSafe:
    cmp byte [vwState], 3
    jne short vwExpired
    cmp byte [tdAccess], 1
    jne short vwExpired
    jmp short vwCheck

; The handshake and all prior text or control data have been ACKed.
; A partial WS control may still use the shared region. Wait for it.
%ifdef APP170F
%else
vwIdle:
    ret
%endif
%ifdef APP170C
; No BIOS, DOS or input service from IRQ0. G can advance the approved
; page after the prior TCP segment has been fully acknowledged.
vcTimer:
%ifdef APP170F
    cmp byte [vwState], 1
    jne short pfHeartbeat
    cmp word [vwWindow], 186
    jb short vwIdle
    jmp near pfBDAStart
pfHeartbeat:
%ifdef APP170G
    jmp near vgTimer
%else
    ; Keep an acknowledged READY live while awaiting the first safe
    ; foreground scan. An IRQ never reads an application screen for TCP.
    cmp byte [vwState], 2
    je short pfBeat
    cmp byte [vwState], 3
    jne short vwIdle
pfBeat:
%endif
%else
    cmp byte [vwState], 3
    jne short vwIdle
%endif
%ifdef APP170G
%else
    cmp ax, 55
    jb short vwIdle
    cmp byte [txState], 0
    jne short vcFragment
    jmp near vwHeartbeat
%endif
vcFragment:
    mov si, vwPing
    mov cx, 2
    jmp near vwStatus
%endif
%ifdef APP170F
vwIdle:
    ret
%endif
vwPoll:
%ifdef APP170C
    cmp byte [ltIRQ], 0
    jne short vcTimer
%endif
%ifdef FULL170
    ; tcpPoll has checked the control slot before dispatch.
%else
    cmp word [tcpCtlUsed], 0
    jne short vwIdle
%endif
    ; Wait for space for one complete 80-column row plus headers.
    ; Full 1.52 can fit more rows within the remaining receive window.
    cmp word [vwWindow], 186
    jb short vwIdle
%ifdef FULL152
%ifdef FULL170
    ; vwWindow is already clamped to the agreed MSS.
%else
    cmp word [fvMSS], 186
    jb short vwIdle
%endif
%endif
%ifdef FULL170
    mov dl, [vwState]
    cmp dl, 1
    jne short vwRun
    jmp near vwPrompt
vwRun:
    cmp dl, 2
%else
    cmp byte [vwState], 1
    jne short vwRun
    jmp near vwPrompt
vwRun:
    cmp byte [vwState], 2
%endif
    je short vwEnable
%ifdef APP170H
    ; An ACKed final video frame can be committed before giving input
    ; the foreground slot; never commit an unacknowledged TCP segment.
    cmp byte [txState], 3
    jne short fhNotCommitted
    push ax
    call vtSame
    pop ax
    jae short fhCommit
    jmp near vwPause
fhCommit:
    push ax
    call ntPump
    pop ax
fhNotCommitted:
%endif
    cmp byte [txState], 0
    jne short vwContinue
%ifdef FULL153
    cmp byte [rkMode], 0
    je short rkNoInput
    push ax
    call rkPoll
    pop ax
    jb short vwIdle
rkNoInput:
%endif
    cmp ax, 55
    jae short vwHeartbeat
    mov ax, [lanTicks]
    sub ax, [vwSample]
%ifdef FULL152
    ; A recently sent screen can be followed on the next timer tick.
    cmp ax, [fvCadence]
%else
    cmp ax, 3
%endif
    jb short vwIdle
    cmp byte [vwState], 4
    jne short vwBegin
    mov ax, [lanTicks]
    mov [vwSample], ax
    call vtPrepare
    jb short vwIdle
    jmp near vwAccept
vwEnable:
    cmp byte [vwApproved], 1
    jne short vwInvalid
    mov byte [vwState], 3
    mov byte [tdAccess], 1
vwBegin:
    mov ax, [lanTicks]
    mov [vwSample], ax
    call vtSame
    jb short vwPause
%ifdef FULL155
    jmp near ntStart
vwContinue:
%else
%ifdef FULL153
    call ntStart
    or al, al
    je short rkSkip
    jmp near ntPump
rkSkip:
    ret
%else
    call ntStart
    or al, al
    je short vwIdle
    jmp near ntPump
%endif
vwContinue:
%endif
    cmp ax, 55
    jb short vwScan
    ; During a fragmented message only a WS control is allowed.
%ifdef FULL155
    mov si, vwPing
%ifdef APP170C
    mov cx, 2
    jmp short vcStatus
%else
    mov cx, 2
    jmp short vwStatus
%endif
%else
    mov si, vwPing
    mov cx, 2
    jmp near vwStatus
%endif
vwScan:
    call vtSame
    jb short vwPause
    jmp near ntPump
vwInvalid:
    jmp near tcpInvalid
vwHeartbeat:
%ifdef FULL155
    mov si, vwLive
%ifdef APP170C
    mov cx, 6
    jmp short vcStatus
%else
    mov cx, 6
    jmp short vwStatus
%endif
%else
    mov si, vwLive
    mov cx, 6
    jmp near vwStatus
%endif

; State 4 suspends capture while retaining the approved connection.
; Never start a text message in the middle of a binary one.
vwPause:
%ifdef FULL153
vwDropped:
%ifdef APP170G
    cmp byte [vwStop], 0
    jne short vwInvalid
    ; Cancel pending input. A new full image must be acknowledged
    ; before re-enabling the originally approved endpoint.
    call vgSuspend
%else
    ; A keyboard grant never crosses a display change.
    cmp byte [rkMode], 0
    jne short vwInvalid
%endif
%endif
%ifdef FULL155
    mov byte [vwState], 4
    mov byte [tdAccess], 0
    cmp byte [txState], 2
    pushf
    call ntDetach
    popf
    mov si, vwPaused
    mov cx, 7
%ifdef APP170C
    jne short vcStatus
    mov si, vwPartial
    mov cl, 10
vcStatus:
    jmp near vwStatus
%else
    jne short vwStatus
    mov si, vwPartial
    mov cl, 10
    jmp short vwStatus
%endif
%else
%ifdef FULL152
    ; Only a published non-final fragment needs a cancellation byte.
%ifdef FULL153
%else
vwDropped:
%endif
    cmp byte [txState], 2
    je short vwWasOpen
%else
    cmp byte [txState], 0
    je short vwNoPartial
    cmp byte [txState], 3
    je short vwNoPartial
    cmp byte [txState], 2
    je short vwWasOpen
vwDropped:
    cmp byte [txCount], 0
    jne short vwWasOpen
vwNoPartial:
%endif
    mov bx, 7
    jmp short vwAbort
vwWasOpen:
    mov bx, 10
vwAbort:
    mov byte [vwState], 4
    mov byte [tdAccess], 0
    push bx
    call ntDetach
    pop cx
    mov si, vwPartial
    cmp cl, 10
    je short vwNotify
    mov si, vwPaused
vwNotify:
    jmp near vwStatus
%endif

; The peer cannot select a mode, page or address. An ambiguous text
; layout never gets a prompt. The audio acknowledgement in graphics
; mode cannot authorize present or future text.
vwPrompt:
    mov byte [popAudio], 0
    call vtPrepare
    jae short vwText
    call popSelect
    jb short vwDecline
    cmp byte [popAudio], 1
    jne short vwDecline
    call popRun
    jmp short vwDecline
vwText:
%ifdef APP170F
    cmp byte [pfAT], 1
    jne short pfBIOS
    jmp near pfStart
pfBIOS:
    call pfValid
    jne short vwDecline
%endif
    call popRun
%ifdef APP170C
    ; The modal wait can outlive the DHCP lease. Do not send READY.
%ifdef APP181
    cmp byte [skLive], 1
    je short vcFresh
%endif
    cmp byte [leaseState], 0
    je short vcFresh
    call ltLeaseValid
    jb short vcFresh
    jmp near tcpForget
vcFresh:
%endif
    cmp byte [vwApproved], 1
    jne short vwDecline
    call vtSame
    jb short vwDecline
%ifdef APP170F
    call pfValid
    jne short vwDecline
%endif
vwAccept:
%ifdef APP170F
    ; READY is also sent after PAUSE. Only a new local grant owns a
    ; feedback sequence, never a resumed capture inside that grant.
    mov al, 2
    xchg al, [vwState]
    push ax
    call vwCheck
    pop ax
    jb short vwDecline
    cmp al, 1
    jne short pfResume
    call pfYes
pfResume:
%else
    mov byte [vwState], 2
    call vwCheck
    jb short vwDecline
%endif
    mov si, vwReady
    mov cx, 7
vwStatus:
    call vwCopy
    jmp near tcpLiveSend
vwDecline:
    call vwClear
    mov si, vwDenied
    mov cx, 12
    call vwCopy
    jmp near tcpSingle
vwCopy:
    mov di, tcpStore
    mov [tcpUsed], cx
    rep movsb
    ret

; Clear the permission on all terminal paths, even before the first
; text sweep. ntDetach handles an active row and its change detectors.
%ifdef FULL170
vwClear:
%ifdef APP170F
    call pfAbort
%endif
    cmp byte [vwState], 0
    jne short vwDetach
    jmp near ntDetach
vwDetach:
    call mcCancel
    xor ax, ax
    mov [vwState], ax
    mov [vwApproved], ax
    push es
    push cs
    pop es
    mov di, rkMode
    mov cx, 8
    rep stosw
    ; Shared cleanup restores ES after wiping the header and the slot.
    jmp near ntClear
%else
vwClear:
    cmp byte [vwState], 0
    je short vwClean
%ifdef FULL155
    call mcCancel
%endif
    xor ax, ax
    mov [vwState], ax
%ifdef FULL153
%ifdef FULL154
    ; Wipe keyboard, pointer and endpoint state even before the first sweep.
    push es
    push cs
    pop es
    mov di, rkMode
%ifdef FULL155
    mov cx, 8
    rep stosw
%else
    mov cx, 7
    rep stosw
    stosb
%endif
    pop es
%else
    mov [rkMode], ax
    mov [rkWord], ax
%endif
%endif
    mov [vwApproved], ax
    mov [tdAccess], al
    mov [tdSource+8], ax
    cmp byte [ntActive], 0
    jne short vwClean
    push es
    push cs
    pop es
%ifdef FULL151
    jmp near ntWipe
%else
    mov di, tcpStore
    mov cx, 768
    rep stosw
    pop es
%endif
vwClean:
    ret
%endif
%ifdef APP170G
; Entered only from the serialized TCP poll, not from RX or INT 1Ch.
; AX is age in BIOS ticks. One clock visit consumes at most one row.
; No BIOS mode/cursor service, DOS reentry or application input here.
%ifdef APP170H
fhHoldMark:
    dw 0
fhHoldValid:
    db 0
%endif
%ifdef APP170J
%include "KEYPRIORITY170J.INC"
%endif
vgTimer:
    cmp byte [vwApproved], 1
    jne short vgInvalid
    cmp byte [wsKeyText], 0
    je short vgInvalid
    cmp byte [umMode], 0
    jne short vgReturn
    cmp byte [pfSent], 0
    jne short vgReturn
    cmp byte [tcpState], 6
    jne short vgReturn
    cmp word [tcpCtlUsed], 0
    jne short vgReturn
    cmp word [vwWindow], 6
    jb short vgReturn
    cmp ax, 55
    jb short vgReady
    cmp byte [txState], 0
    je short vgLive
    jmp near vcFragment
vgLive:
    jmp near vwHeartbeat
vgReady:
    cmp word [vwWindow], 186
    jb short vgReturn
    mov al, [vwState]
    cmp al, 2
    je short vgEnable
    cmp al, 3
    je short vgActive
    cmp al, 4
    jne short vgInvalid
    ; Revalidate the whole BDA descriptor before resuming. The timer
    ; never calls the BIOS and never widens a previously trusted aperture.
    cmp word [ntActive], 0
    jne short vgInvalid
    mov ax, [lanTicks]
    sub ax, [vwSample]
    cmp ax, 3
    jb short vgReturn
    mov ax, [lanTicks]
    mov [vwSample], ax
    call vgProbe
    jb short vgReturn
    jmp near vwAccept
vgReturn:
    ret
vgInvalid:
    jmp near tcpInvalid
vgEnable:
    cmp word [ntActive], 0
    jne short vgInvalid
    mov byte [vwState], 3
    mov byte [tdAccess], 1
    jmp short vgBegin
vgActive:
    cmp word [ntActive], 0x0101
    jne short vgInvalid
%ifdef APP170H
    ; Publish BIOS lock flags only after the initial page has been ACKed.
    call ihInitial
    jb short vgReturn
    ; Reject stale input without entering BIOS or a mouse driver in IRQ.
    ; A completed reply owns this TCP visit.
    call exExpire
    jb short vgReturn
    ; Keep physical lock indicators current when input is otherwise idle.
    call khLocks
khLocksReturn:
    jb short vgReturn
%endif
    cmp byte [txState], 0
    jne short vgContinue
    mov ax, [lanTicks]
    sub ax, [vwSample]
    cmp ax, [fvCadence]
    jb short vgReturn
%ifdef APP170J
    call kaHold
    jae short kaContinue
    ; Keep checking the active layout even while a new frame is held.
    call vgDescriptor
%ifdef APP190
    jb short vgPause
%else
    jae short kaReturn
    jmp near vgPause
%endif
kaReturn:
    ret
kaContinue:
%endif
vgBegin:
%ifdef APP170J
    mov byte [kaBudget], 0
%endif
    mov ax, [lanTicks]
    mov [vwSample], ax
    call vgDescriptor
    jb short vgPause
    ; Read the active page's BDA cursor. Hidden or invalid positions
    ; have the same FFFFh representation as the foreground implementation.
    mov ax, 0x40
    mov es, ax
    mov dx, 65535
    test byte [es:97], 32
    jne short vgCursor
    xor bx, bx
    mov bl, [tdSource+1]
    shl bx, 1
    mov ax, [es:bx+80]
    cmp al, [tdWidth]
    jae short vgCursor
    cmp ah, [tdHeight]
    jae short vgCursor
    mov dx, ax
vgCursor:
    push cs
    pop es
    jmp near ntStart
vgContinue:
    ; A plain viewer may immediately reuse its acknowledged record.
    ; Interactive endpoints retain a foreground input opportunity.
    cmp byte [txState], 3
    jne short vgProgress
%ifdef APP170H
    ; Reserve a bounded opportunity for a foreground input visit.
    ; Unrelated TCP control traffic cannot extend this ACK timestamp.
    cmp word [rkWord], 0
    je short fhClockRun
    cmp byte [fhHoldValid], 1
    jne short fhClockRun
    mov ax, [lanTicks]
    sub ax, [fhHoldMark]
    cmp ax, 4
    jae short fhClockRun
    ret
fhClockRun:
%endif
    cmp byte [rkMode], 0
    jne short vgProgress
    call ntPump
    jmp short vgBegin
vgProgress:
    call vgDescriptor
    jb short vgPause
    jmp near ntPump
vgPause:
    jmp near vwPause

; Timer-only reconstruction of a linear text descriptor. The previous
; 32 KiB aperture came from vtPrepare's positive enhanced-adapter BIOS
; result; a BDA-only probe must never promote 4/16 KiB to 32 KiB.
; Legacy color B800 has a 16 KiB window; unverified mono B000 has 4 KiB.
; Treat a BDA 0 last-row value as the conventional 25-line legacy case.
; No screen reads, BIOS calls, port IO or stack-resident scratch buffers.
vgProbe:
%ifdef OPT190F
    ; CX=0 resumes an approved display. CX=25 from pfBDAProbe requests
    ; the stricter initial layout. The same byte-range and BDA checks
    ; run here and before each captured row. Never publish a candidate
    ; until it passes. Keep the last trusted adapter in SI:DI on failure.
    xor cx, cx
vgReadBDA:
    mov word [tdSource+8], 0
    mov ax, 0x40
    mov es, ax
    mov al, [es:73]
    mov ah, [es:98]
    mov dx, [tdSource]
    mov si, dx
    mov di, [tdSource+6]
    mov bx, 16384
    cmp al, 7
    jne short vgColorCard
    mov bh, 16
    cmp dl, 7
    je short vgSameCard
    jmp short vgUseLimit
vgColorCard:
    cmp dl, 7
    je short vgUseLimit
vgSameCard:
    or cx, cx
    jne short vgUseLimit
    cmp di, 32768
    jne short vgUseLimit
    mov bh, 128
vgUseLimit:
    mov [tdSource+6], bx
    mov [tdSource], ax
    mov ax, [es:78]
    mov [tdOrigin], ax
    mov ax, [es:76]
    mov [vtSize], ax
    mov al, [es:132]
    mov [vtLast], al
    or al, al
    jne short vgRowsKnown
    mov al, 24
vgRowsKnown:
    inc al
    mov ah, al
    mov al, [es:74]
    mov [tdWidth], ax
    push cs
    pop es
    ; vgLayout also checks the full BDA width word and the CRT port.
    ; It preserves CX, SI and DI on both success and failure.
    call vgLayout
    jb short vgProbeBad
    jcxz vgPublish
    cmp byte [tdHeight], cl
    jne short vgProbeBad
    mov ax, 2048
    cmp byte [tdWidth], 40
    je short vgClassic
    shl ax, 1
vgClassic:
    cmp ax, [vtSize]
    jne short vgProbeBad
vgPublish:
    ; CF is clear after vgLayout or the successful stride comparison.
    inc byte [tdSource+8]
    ret
vgProbeBad:
    mov [tdSource], si
    mov [tdSource+6], di
    stc
    ret
%else
    mov ax, 0x40
    mov es, ax
    mov ax, [es:73]
    mov dl, al
    mov al, [es:98]
    cmp al, 7
    ja short vgProbeReject
    mov dh, al
    mov bl, 40
    cmp dl, 1
    jbe short vgProbeWidth
    mov bl, 80
    cmp dl, 3
    jbe short vgProbeWidth
    cmp dl, 7
    jne short vgProbeReject
vgProbeWidth:
    xor bh, bh
    cmp bx, [es:74]
    jne short vgProbeReject
    mov cl, [es:132]
    mov ch, cl
    or cl, cl
    jne short vgProbeRows
    mov cl, 24
vgProbeRows:
    cmp cl, 24
    jb short vgProbeReject
    cmp cl, 59
    jbe short vgProbeRowOK
vgProbeReject:
    jmp near vgProbeBad
vgProbeRowOK:
    inc cl
    mov ax, [es:76]
    test al, 1
    jne short vgProbeReject
    mov si, ax
    mov al, bl
    mul cl
    add ax, ax
    cmp ax, si
    ja short vgProbeReject
    mov di, 16384
    cmp word [tdSource+6], 32768
    jne short vgProbeLegacy
    ; The enhanced result belongs to the previously validated adapter.
    ; A switch between B800 and B000 can select a different physical
    ; card, so it cannot inherit the other card's larger aperture.
    cmp byte [tdSource], 7
    je short vgProbeOldMono
    cmp dl, 7
    jne short vgProbeEnhanced
    jmp short vgProbeLegacy
vgProbeOldMono:
    cmp dl, 7
    je short vgProbeEnhanced
vgProbeLegacy:
    cmp dl, 7
    jne short vgProbeBound
    mov di, 4096
    jmp short vgProbeBound
vgProbeEnhanced:
    mov di, 32768
vgProbeBound:
    xor ax, ax
    mov al, dh
    mul si
    or dx, dx
    jne short vgProbeBad
    cmp ax, [es:78]
    jne short vgProbeBad
    mov bx, ax
    add ax, si
    jb short vgProbeBad
    cmp ax, di
    ja short vgProbeBad
    ; Read mode and page once more after the arithmetic. pfCheck also
    ; checks all BDA geometry and the CRTC base before accepting it.
    mov al, [es:73]
    mov ah, [es:98]
    mov [tdSource], ax
    mov [tdOrigin], bx
    mov [tdSource+6], di
    mov [vtSize], si
    mov [vtLast], ch
    mov al, [es:74]
    mov ah, cl
    mov [tdWidth], ax
    call pfCheck
    jne short vgProbeBad
    mov word [tdSource+8], 1
    push cs
    pop es
    clc
    ret
vgProbeBad:
    mov word [tdSource+8], 0
    push cs
    pop es
    stc
    ret
%endif

; The source was established by vtPrepare or pfBDAProbe. Reconfirm its
; dimensions, page stride and byte range before using it in the timer.
vgDescriptor:
    cmp word [tdSource+8], 1
    jne short vgBadLayout
%ifdef OPT190F
vgLayout:
%endif
    cmp byte [tdSource+1], 7
    ja short vgBadLayout
    mov ax, [tdWidth]
    cmp ah, 25
    jb short vgBadLayout
    cmp ah, 60
    ja short vgBadLayout
    mov dl, [vtLast]
    or dl, dl
    jne short vgKnownRows
    mov dl, 24
vgKnownRows:
    inc dl
    cmp dl, ah
    jne short vgBadLayout
    mov dl, [tdSource]
    mov bl, 40
    cmp dl, 1
    jbe short vgWidth
    mov bl, 80
    cmp dl, 3
    jbe short vgWidth
    cmp dl, 7
    jne short vgBadLayout
vgWidth:
    cmp al, bl
    jne short vgBadLayout
    mul ah
    add ax, ax
    cmp ax, [vtSize]
    ja short vgBadLayout
    test byte [vtSize], 1
    jne short vgBadLayout
    xor ax, ax
    mov al, [tdSource+1]
    mul word [vtSize]
    or dx, dx
    jne short vgBadLayout
    cmp ax, [tdOrigin]
    jne short vgBadLayout
    add ax, [vtSize]
    jb short vgBadLayout
    cmp ax, [tdSource+6]
    ja short vgBadLayout
    cmp word [tdSource+6], 32768
    ja short vgBadLayout
    call pfValid
    jne short vgBadLayout
    clc
    ret
vgBadLayout:
    stc
    ret
%endif
vwEnd:
%ifdef FULL153
%include "RK153.INC"
%endif
