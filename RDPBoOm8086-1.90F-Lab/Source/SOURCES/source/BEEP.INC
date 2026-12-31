; Local PC speaker cues. Sequence entries are duration (hundredths of
; a second) and PIT channel 2 divisor. Zero divisor means silence.
; The DOS wait loop advances them, with no spin delays or timer hooks.
%ifdef FULL154
; A byte duration followed by a word divisor. A lone zero terminates.
toneRequest:
    db 11
    dw 1356
    db 11
    dw 0
    db 11
    dw 1356
    db 11
    dw 0
    db 11
    dw 1356
    db 0
toneYes:
    db 16
    dw 1808
    db 6
    dw 0
    db 18
    dw 1136
    db 0
toneNo:
    db 30
    dw 5424
    db 0
%else
toneRequest:
    dw 11,1356,11,0,11,1356,11,0,11,1356,0,0
toneYes:
    dw 16,1808,6,0,18,1136,0,0
toneNo:
    dw 30,5424,0,0
%endif
toneSeq:
    dw 0
toneNext:
    dw 0
toneBusy:
    db 0
toneOwn:
    db 0

toneStep:
    cmp byte [toneBusy], 0
    jne short toneDone
    mov si, [toneSeq]
    or si, si
    je short toneDone
    mov ax, [dlgElapsed]
    cmp ax, [toneNext]
    jb short toneDone
%ifdef FULL154
    call toneStop
    xor ax, ax
    lodsb
%else
    call toneStop
    lodsw
%endif
    or ax, ax
    je short toneFinished
    add ax, [dlgElapsed]
    mov [toneNext], ax
    lodsw
    mov [toneSeq], si
    or ax, ax
    je short toneDone
    mov bx, ax
    ; Only touch an idle gate. Preserve the other six port bits.
    pushf
    cli
%ifdef FULL154
    call popGate
%else
    mov dx, 0x61
    in al, dx
    and al, 3
%endif
    jne short toneConflict
%ifdef FULL155
    mov dl, 0x43
    mov al, 0xb6
    out dx, al
    dec dx
    mov al, bl
    out dx, al
    mov al, bh
    out dx, al
    mov dl, 0x61
%else
    mov dx, 0x43
    mov al, 0xb6
    out dx, al
    dec dx
    mov al, bl
    out dx, al
    mov al, bh
    out dx, al
    mov dx, 0x61
%endif
    in al, dx
    or al, 3
    out dx, al
%ifdef FULL170
    inc byte [toneOwn]
%else
    mov byte [toneOwn], 1
%endif
    popf
    ret
toneConflict:
    popf
    mov byte [toneBusy], 1
toneFinished:
    mov word [toneSeq], 0
toneDone:
    ret

toneStop:
    cmp byte [toneOwn], 1
    jne short toneDone
%ifdef FULL170
    dec byte [toneOwn]
%else
    mov byte [toneOwn], 0
%endif
    pushf
    cli
    mov dx, 0x61
    in al, dx
    mov ah, al
    and al, 3
    cmp al, 3
    jne short toneConflict
%ifdef FULL170
    ; AL is exactly 3. Clear only those two bits in AH.
    xor al, ah
%else
    mov al, ah
    and al, 0xfc
%endif
    out dx, al
    popf
    ret
