; Source contract for the approved read-only text view, 8086.
; DS=ES=CS, DF clear. Carry clear returns DX=Y:X or FFFFh (hidden).
; No register programming, page selection, video reads or TCP storage.
; The caller must discard the attachment on a geometry check failure.
vtPrepare:
%ifdef FULL170
    call vtMode
    mov word [si+8], 0
%else
    mov word [tdSource+8], 0
    call vtMode
%endif
    cmp bh, 7
    ja short vtFail
%ifdef FULL170
    mov dl, 40
    cmp al, 1
    jbe short vtWidth
    mov dl, 80
    cmp al, 3
    jbe short vtWidth
    cmp al, 7
    jne short vtFail
vtWidth:
    cmp ah, dl
    jne short vtFail
vtClassic:
%else
    cmp al, 1
    ja short vtWide
    cmp ah, 40
    jne short vtFail
    jmp short vtClassic
vtWide:
    cmp ah, 80
    jne short vtFail
    cmp al, 3
    jbe short vtClassic
    cmp al, 7
    jne short vtFail
vtClassic:
%endif
%ifdef FULL170
    mov bl, al
    mov [si], bx
    mov al, ah
    mov ah, 25
    mov [si+2], ax
%else
    mov [si], al
    mov [si+1], bh
    mov [si+2], ah
    mov byte [si+3], 25
%endif
%ifdef FULL170
    mov dx, 16384
    cmp bl, 7
%else
    mov dx, 16384
    cmp al, 7
%endif
    jne short vtBound
%ifdef FULL155
    mov dh, 16
%else
    mov dx, 4096
%endif
vtBound:
    mov [si+6], dx
    ; DCC follows the same conservative bounds as TEXTLAB. Without
    ; a positive EGA or VGA result, never extend to 32 KiB.
    mov ax, 0x1a00
    mov bx, 65535
    call vtVideo
    cmp al, 0x1a
    jne short vtLayout
%ifdef FULL155
    ; DCC 4-5 and 7-8 are enhanced. Only 2 and 10-12 are color.
    mov al, bl
    cmp al, 1
    je short vtMono
    cmp al, 2
    je short vtColor
    sub al, 4
    cmp al, 1
    jbe short vtEnhanced
    sub al, 3
    cmp al, 1
    jbe short vtEnhanced
    sub al, 3
    cmp al, 2
    jbe short vtColor
%else
    cmp bl, 1
    je short vtMono
    cmp bl, 2
    je short vtColor
    cmp bl, 4
    jb short vtFail
    cmp bl, 5
    jbe short vtEnhanced
    cmp bl, 7
    jb short vtFail
    cmp bl, 8
    jbe short vtEnhanced
    cmp bl, 10
    jb short vtFail
    cmp bl, 12
    jbe short vtColor
%endif
vtFail:
    stc
    ret
vtMono:
    cmp byte [si], 7
    jne short vtFail
    jmp short vtLayout
vtColor:
    cmp byte [si], 7
    je short vtFail
    jmp short vtLayout
vtEnhanced:
%ifdef FULL170
    mov byte [si+7], 128
%else
    mov word [si+6], 32768
%endif
vtLayout:
    push es
    mov ax, 0x40
    mov es, ax
    mov al, [es:132]
    mov [vtLast], al
    mov dx, [es:76]
    pop es
%ifdef FULL155
    cmp byte [si+7], 128
%else
    cmp word [si+6], 32768
%endif
    je short vtRows
    or al, al
    je short vtStride
    cmp al, 24
    jne short vtFail
    jmp short vtStride
vtRows:
    cmp al, 24
    jb short vtFail
    cmp al, 59
    ja short vtFail
    inc ax
    mov [si+3], al
vtStride:
    ; At most 80 * 60 * 2 bytes. Check the whole page including
    ; stride padding before comparing the calculated BDA origin.
    mov [vtSize], dx
%ifdef FULL170
    test dl, 1
%else
    mov al, dl
    and al, 1
%endif
    jne short vtFail
    mov al, [si+2]
    mul byte [si+3]
    add ax, ax
    cmp ax, dx
    ja short vtFail
    xor bx, bx
    mov bl, [si+1]
%ifdef FULL155
    ; Check the exclusive end before subtracting the page size.
%ifdef FULL170
    xchg ax, dx
    inc bx
    mul bx
%else
    mov ax, dx
    inc bx
    mul bx
%endif
    or dx, dx
    jne short vtFail
    cmp ax, [si+6]
    ja short vtFail
    sub ax, [vtSize]
    mov [si+4], ax
%else
    mov ax, dx
    mul bx
    or dx, dx
    jne short vtFail
    mov [si+4], ax
    add ax, [vtSize]
    jb short vtFail
    cmp ax, [si+6]
    ja short vtFail
%endif
    mov byte [si+8], 1

; Recheck the mode and BDA *after* reading the active page cursor.
; Missing, hidden and out-of-range cursor positions use FFFFh.
vtSame:
    mov si, tdSource
    ; A layout switch between visits must not query the old cursor.
%ifdef FULL155
    push es
    call vtBDA
    pop es
    jne short vtRefused
%else
    push es
    mov ax, 0x40
    mov es, ax
    mov al, [es:73]
    mov ah, [es:98]
    mov dx, [es:78]
    pop es
    cmp dx, [si+4]
    jne short vtNotReady
    cmp ax, [si]
    je short vtCurrent
vtNotReady:
    jmp near vtRefused
vtCurrent:
%endif
    cmp byte [si+8], 1
    jne short vtRefused
    mov bh, [si+1]
    mov ah, 3
    mov ch, 32
    mov dx, 65535
    call vtVideo
    and ch, 32
    jne short vtHidden
    cmp dl, [si+2]
    jae short vtHidden
    cmp dh, [si+3]
    jb short vtPosition
vtHidden:
    mov dx, 65535
vtPosition:
    push dx
    call vtMode
    pop dx
%ifdef FULL155
    mov bl, al
    cmp bx, [si]
    jne short vtRefused
    cmp ah, [si+2]
    jne short vtRefused
    push es
    call vtBDA
    jne short vtBad
%else
    push es
    mov cx, 0x40
    mov es, cx
    cmp al, [si]
    jne short vtBad
    cmp ah, [si+2]
    jne short vtBad
    cmp bh, [si+1]
    jne short vtBad
    mov di, 73
    cmp bh, [es:di+25]
    jne short vtBad
    cmp al, [es:di]
    jne short vtBad
    mov al, ah
    xor ah, ah
    cmp ax, [es:di+1]
    jne short vtBad
    mov ax, [vtSize]
    cmp ax, [es:di+3]
    jne short vtBad
    mov ax, [si+4]
    cmp ax, [es:di+5]
    jne short vtBad
    mov al, [vtLast]
    cmp al, [es:di+59]
    jne short vtBad
    ; A Hercules BIOS may still report mode 7 during graphics.
    mov al, [es:di+28]
    and al, 2
    jne short vtBad
%endif
    pop es
    clc
    ret
vtBad:
    pop es
vtRefused:
    mov byte [si+8], 0
    stc
    ret

%ifdef FULL155
; Shared cursor and button guard. Check the complete BDA layout and graphics flag.
; Return ZF, ES:DI on the display data, DX preserved.
vtBDA:
    mov ax, 0x40
    mov es, ax
    mov di, 73
    mov al, [es:di]
    mov ah, [es:di+25]
    cmp ax, [si]
    jne short vtEndBDA
    mov ax, [es:di+5]
    cmp ax, [si+4]
    jne short vtEndBDA
    mov al, [si+2]
    xor ah, ah
    cmp ax, [es:di+1]
    jne short vtEndBDA
    mov ax, [vtSize]
    cmp ax, [es:di+3]
    jne short vtEndBDA
    mov al, [vtLast]
    cmp al, [es:di+59]
    jne short vtEndBDA
    ; A Hercules BIOS may still report mode 7 during graphics.
%ifdef FULL170
    test byte [es:di+28], 2
%ifdef APP170G
    jne short vtEndBDA
    mov ax, 0x3d4
    cmp byte [si], 7
    jne short vgPort
    mov al, 0xb4
vgPort:
    cmp ax, [es:di+26]
%endif
vtEndBDA:
%else
    mov al, [es:di+28]
    and al, 2
vtEndBDA:
%endif
    ret

vtMode:
%else
vtMode:
%endif
    mov ax, 0x0f00
    mov bh, 255
    call vtVideo
    and al, 127
    ret
vtVideo:
    push ds
    push es
    int 0x10
    pop es
    pop ds
    mov si, tdSource
    cld
    ret
vtSize:
    dw 0
vtLast:
    db 0
vtEnd:
%ifdef APP170G
; A lost layout cancels a command, never a local STOP. The normal
; call to rkPoll expects carry when a response has used this visit.
vgRkLost:
    cmp byte [vwApproved], 1
    jne short vgLost
    ; vtSame already cleared tdAccess on a changed layout. Check the
    ; grant and local stop independently, then pause the existing session.
    cmp byte [vwState], 3
    jne short vgLost
    call vwCheck
    jb short vgLost
    call vwPause
    stc
    ret
vgLost:
    call tcpInvalid
    stc
    ret

; The caller owns the serialized visit and will detach the old screen.
; Keep only the exact original endpoint grant, with input disabled until
; a complete new text page has been acknowledged. No replay across PAUSE.
; DS=ES=CS, DF clear. AX, CX and DI are scratch. Preserve txState.
vgSuspend:
    pushf
    cli
    call mcCancel
    xor ax, ax
    mov di, rkFlags
    mov cx, 13
    rep stosb
    mov [mcStatus], al
    mov [tdSource+8], ax
    cmp byte [rkMode], 0
    je short vgClear
    ; FFh cannot be reported as a lock sample (rkLocks returns 0..7).
    ; Mark only a suspended input route, never initial approval or /view.
    ; rkPoll must set both bytes from a fresh K report after the full page.
    mov word [rkMode], 0xff01
vgClear:
    popf
    ret
%endif
