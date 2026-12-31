; Text pointer experiment. Pure 8086, one serialized guest, DS=CS and DF=0.
; No port access or host events. One ordered stream for keyboard and mouse.
; Local controller calls kgStart/kgResume, msInit and an initial msLocal.
; msPause/msStop before changing mode, page, region, link or driver.
; Coordinates are zero-based. All spans are counts, not maximum indices.
; Only local observations set the physical button state.

msPause:
    call msWipe
    jmp short kgPause
msStop:
    call msWipe
    jmp short kgStop
msKey:
    cmp byte [msSeen], 1
    jne short kgDrop
    call kgEvent
    cmp byte [kbMode], 0
    jne short msReturn
msWipe:
    push es
    push ds
    pop es
    mov di, msData
    xor ax, ax
    mov cx, 10
    rep stosw
    pop es
msReturn:
    ret
msRelease:
    ; Drop virtual buttons and pending Alt codes on a focus change.
    xor ax, ax
    cmp byte [msOwner], 2
    jne short msNoRemote
    mov word [msButtons], 0x0100
    mov [msOwner], al
msNoRemote:
    jmp near kbStep

; SI indexes the 20-byte structure below. ZF is the success result.
msCurrent:
    cmp bx, [msEpoch]
    jne short msReturn
msActive:
    mov si, msData
    cmp byte [kbMode], 1
    ret

; The local test supervisor supplies elapsed simulated BIOS ticks in AL
; (saturated at 255). Only a current link heartbeat can refresh the lease.
; No dependence on the arrival of a later keyboard or mouse packet.
msBeat:
    call msCurrent
    jne short msReject
    or bx, bx
    je short msReject
    jmp short msRenew
msTick:
    call msActive
    jne short msReject
    cmp byte [si+19], 0
    je short msReject
    sub [si+19], al
    ja short msReject
    jmp short msStop

; AL columns, AH rows, CX driver width, DX driver height.
; A geometry change must start a new text epoch.
msInit:
    ; An uninitialized mouse has epoch zero.
    xor bx, bx
    call msCurrent
    jne short msReject
    cmp al, 20
    jb short msReject
    cmp ah, 12
    jb short msReject
    mov bl, al
    cmp cx, bx
    jb short msReject
    mov bl, ah
    cmp dx, bx
    jb short msReject
    mov [msCols], ax
    mov [si+4], cx
    mov [si+6], dx
    mov ax, [kgEpoch]
    mov [si], ax
msRenew:
    mov byte [si+19], 55
msOK:
    mov al, 1
    ret

; CX and DX are raw coordinates returned by an external local sampler.
; AL contains button flags. Ignore wheel/extra bits, never consume counters.
; Consecutive identical polls cannot undo a virtual move.
msLocal:
    mov bx, [kgEpoch]
    call msCurrent
    jne short msReject
    cmp cx, [si+4]
    jae short msBadLocal
    cmp dx, [si+6]
    jae short msBadLocal
    and al, 7
    cmp byte [si+14], 0
    je short msNew
    cmp al, [si+16]
    jne short msTake
    cmp cx, [si+8]
    jne short msTake
    cmp dx, [si+10]
    jne short msTake
msReject:
msDrop:
    xor al, al
    ret
msTake:
    ; After local intervention, wait for an all-up report before
    ; accepting another virtual press. Movement with no buttons is fine.
    mov byte [si+18], 1
msNew:
    mov ah, al
    mov [msPhysical], ax
    ; Set seen and local owner together. Assembly layout checked at build.
    mov word [si+14], 0x0101
    mov [si+8], cx
    mov [si+10], dx
    mov ax, dx
    xor bh, bh
    mov bl, [si+3]
    mul bx
    div word [si+6]
    mov [msCell+1], al
    mov ax, cx
    mov bl, [si+2]
    mul bx
    div word [si+4]
    mov [msCell], al
    jmp short msOK
msBadLocal:
    ; A changed coordinate range invalidates the reference text page.
    jmp near msPause

; AL buttons, DL column, DH row, BX epoch, CX sequence.
; Returns AL=2 and CX,DX = driver targets only for an accepted report.
; A rejected stale report cannot change state. Bad current input closes
; both devices. Blocked but well-formed reports consume sequence numbers.
msRemote:
    call msCurrent
    jne short msDrop
    cmp byte [si+14], 1
    jne short msDrop
    cmp bx, [kgEpoch]
    jne short msDrop
    cmp cx, [kgNext]
    jb short msDrop
    jne short msFault
    inc cx
    je short msFault
    mov [kgNext], cx
    cmp al, 7
    ja short msFault
    cmp dl, [si+2]
    jae short msFault
    cmp dh, [si+3]
    jae short msFault
    cmp byte [si+16], 0
    jne short msDrop
    or al, al
    je short msAccept
    cmp byte [si+18], 0
    jne short msDrop
msAccept:
    xor ah, ah
    mov [msButtons], ax
    mov byte [si+15], 2
    mov [si+12], dx
    ; The first address in a cell is ceil(index * span / count).
    ; Use both halves of the product even on 40-column adapters.
    mov cx, [si+4]
    call msScale
    push ax
    mov cx, [si+6]
    inc si
    call msScale
    mov dx, ax
    pop cx
    mov al, 2
    ret
msFault:
    jmp near msStop
msScale:
    ; SI points one byte higher on the second axis.
    mov al, [si+12]
    mov bl, [si+2]
    xor ah, ah
    xor bh, bh
    mul cx
    div bx
    or dx, dx
    je short msReturnScale
    inc ax
msReturnScale:
    ret

; SI offsets in msData (20 bytes total). Cell, seen/owner, physical/
; buttons and buttons/wait are deliberately written in word pairs.
;  0 epoch    2 cols      3 rows    4 width     6 height
;  8 lastX   10 lastY    12 cell   14 seen     15 owner
; 16 physical 17 buttons 18 waitUp 19 life
msData:
msEpoch:
    dw 0
msCols:
    db 0
msRows:
    db 0
msWidth:
    dw 0
msHeight:
    dw 0
msLastX:
    dw 0
msLastY:
    dw 0
msCell:
    dw 0
msSeen:
    db 0
msOwner:
    db 0
msPhysical:
    db 0
msButtons:
    db 0
msWaitUp:
    db 0
msLife:
    db 0
msEnd:
