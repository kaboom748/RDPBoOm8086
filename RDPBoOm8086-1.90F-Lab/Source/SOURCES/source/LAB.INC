; /LAB is a foreground exercise using only local BIOS events.
; It does not open a handle, send a request or stay resident on exit.
; Reuse the dialog's one save area after restoring the approval prompt.
labBegin:
    call toneStop
    mov byte [dlgWrite], 1
    call dlgCells
    call dlgSame
    jae short labLayout
    jmp near dlgCancel
labLayout:
    mov byte [dlgWidth], 38
    mov byte [dlgHeight], 5
    cmp byte [dlgCols], 39
    jae short labCorner
    mov byte [dlgWidth], 19
    mov byte [dlgHeight], 6
labCorner:
    mov al, [dlgCols]
    sub al, [dlgWidth]
    sub al, 1
    mov [dlgLeft], al
    mov byte [dlgTop], 0
    mov byte [dlgWrite], 0
    call dlgCells
    call dlgFrame
    mov si, labWide
    mov dx, 0x0123
    cmp byte [dlgWidth], 38
    je short labTitle
    mov si, labSmall
    mov dx, 0x0110
labTitle:
    push dx
    call dlgTable
    pop dx
    mov bl, 0x30
    mov al, [dlgPage]
    add al, 48
    call dlgOne
    call labActive
    mov byte [dlgSeconds], 45
    call labCounter
    cmp byte [cmd], 14
    jne short labClock
    call ramDuring
labClock:
    mov di, toneYes
    call labResetClock
    jmp short labLoop
labInvalid:
    jmp near dlgCancel
labLoop:
    int 0x28
    cld
    call dlgSame
    jb short labInvalid
    call dlgTime
    jb short labInvalid
    cmp ax, 4500
    jb short labRead
    jmp near labExpired
labRead:
    ; Check Esc before doing timer, sound or resynchronization work.
    mov ah, 1
    int 0x16
    je short labTick
    xor ah, ah
    int 0x16
    cmp al, 27
    jne short labKey
    jmp near labStop
labKey:
    and al, 0xdf
    cmp al, 76
    jne short labPauseKey
    jmp near labLost
labPauseKey:
    cmp al, 80
    jne short labResumeKey
    cmp byte [labState], 1
    je short labTick
    mov byte [labState], 1
    mov si, labPausedText
    call dlgTable
    jmp short labTick
labResumeKey:
    cmp al, 82
    jne short labTick
    cmp byte [labState], 1
    jne short labTick
    mov byte [labState], 2
    mov ax, [dlgElapsed]
    add ax, 100
    mov [labSyncUntil], ax
    mov si, labSyncText
    call dlgTable
labTick:
    call toneStep
    cmp byte [labState], 2
    jne short labSecond
    mov ax, [dlgElapsed]
    cmp ax, [labSyncUntil]
    jb short labSecond
    call labActive
labSecond:
    mov ax, [dlgElapsed]
    mov bl, 100
    div bl
    mov ah, 45
    sub ah, al
    cmp ah, [dlgSeconds]
    je short labRepeat
    mov [dlgSeconds], ah
    call labCounter
labRepeat:
    jmp near labLoop
labCounter:
    mov dx, 0x0220
    cmp byte [dlgWidth], 38
    je short labDigits
    mov dl, 13
labDigits:
    jmp near dlgDigits
labActive:
    mov byte [labState], 0
    mov si, labActiveText
    jmp near dlgTable
labResetClock:
    mov [toneSeq], di
    mov word [toneNext], 0
    call dosClock
    mov [startTick], ax
    mov word [dlgElapsed], 0
    mov word [dlgBudget], 65535
    ret

labLost:
    mov byte [exitCode], 4
    mov si, labLostText
    mov di, labFall3
    jmp short labEnd
labExpired:
    mov byte [exitCode], 3
    mov si, labExpiredText
    jmp short labDown
labStop:
    mov byte [exitCode], 0
    mov si, labStoppedText
labDown:
    mov di, labFall2
labEnd:
    ; No further input is accepted once an end event has been received.
    mov byte [labState], 3
    call toneStop
    call dlgFrame
    call dlgTable
    mov si, labEndWide
    cmp byte [dlgWidth], 38
    je short labEndLabel
    mov si, labEndSmall
labEndLabel:
    call dlgTable
    call labResetClock
labLast:
    int 0x28
    cld
    call dlgSame
    jb short labAbort
    call dlgTime
    jb short labAbort
    cmp ax, 120
    jae short labDone
    call toneStep
    jmp short labLast
labAbort:
    jmp near dlgCancel
labDone:
    jmp near dlgRestore

labWide:
    db 1,2,0x30,177,219,' RDPBoOm8086   LOCAL LAB',0
    db 1,30,0x30,'Page ',0
    db 2,17,0x70,' Esc ',0,2,22,0x1f,' Stop',0
    db 3,2,0x1b,'P',0,3,3,0x1f,' Pause',0
    db 3,13,0x1b,'R',0,3,14,0x1f,' Resync',0
    db 3,25,0x1b,'L',0,3,26,0x1f,' Link loss',0,255
labSmall:
    db 1,2,0x30,'LOCAL LAB  Pg ',0
    db 3,1,0x70,' Esc ',0,3,6,0x1f,'Stop P Pause',0
    db 4,2,0x1b,'R Sync  L Loss',0,255
labActiveText:
    db 2,2,0x2f,'  ACTIVE  ',0,255
labPausedText:
    db 2,2,0x6f,'  PAUSED  ',0,255
labSyncText:
    db 2,2,0x3f,'   SYNC   ',0,255
labStoppedText:
    db 2,2,0x70,' STOPPED  ',0,255
labLostText:
    db 2,2,0x4f,'   LOST   ',0,255
labExpiredText:
    db 2,2,0x6f,' EXPIRED  ',0,255
labEndWide:
    db 1,2,0x30,'RDPBoOm8086   LOCAL LAB',0
    db 2,14,0x1f,'Simulation ended.',0
    db 3,2,0x1b,'No connection was opened.',0,255
labEndSmall:
    db 1,2,0x30,'LOCAL LAB',0
    db 3,2,0x1f,'Demo ended.',0
    db 4,2,0x1b,'No link opened.',0,255
labState:
    db 0
labSyncUntil:
    dw 0
labFall2:
    dw 16,1136,6,0,18,1808,0,0
labFall3:
    dw 12,5424,10,0,12,5424,10,0,12,5424,0,0
