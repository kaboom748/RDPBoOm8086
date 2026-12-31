; US 101-key translation for a private guest. No BIOS, port or RAM writes.
; AL = set 1 make code, bit 7 denotes an E0 prefix. AH = BIOS shift flags.
; Return the enhanced keyboard word in AX, or 0000h for an unmapped chord.
; DS = CS. Scratch BX, DX, flags. No stack beyond the near return address.
; Alt takes precedence over Ctrl, Ctrl over Shift. Caller handles Alt digits,
; lock changes, modifier releases, Pause, Break and the reset request first.
; Reference: Phoenix System BIOS for IBM PC/XT/AT, AH=10h/11h, pp. 156-159.
kmWord:
    mov dh, ah
    mov dl, ah
    and dl, 15
    mov ah, al
    cmp al, 0x39
    ja short kmOther
    xor bh, bh
    mov bl, al
    add bx, kmPlain
    mov al, [bx]
    or al, al
    je short kmNone
    cmp ah, 0x39
    je short kmDone
    cmp dl, 8
    jae short kmAlt
    cmp dl, 4
    jae short kmCtrl
    ; Invert Shift only for letters under Caps Lock. Either Shift suffices.
    cmp al, 97
    jb short kmNormal
    and dh, 64
    je short kmNormal
    or dl, dl
    jne short kmDone
    jmp short kmShift
kmNormal:
    or dl, dl
    je short kmDone
kmShift:
    mov al, [bx+58]
kmDone:
    ret
kmNone:
    xor ax, ax
    ret
kmAlt:
    cmp al, 9
    jne short kmAltRow
    mov ax, 0xa500
    ret
kmAltRow:
    cmp ah, 2
    jb short kmScan
    cmp ah, 13
    ja short kmScan
    add ah, 0x76
    jmp short kmScan
kmCtrl:
    cmp ah, 3
    je short kmScan
    mov al, [bx+116]
    or al, al
    je short kmNone
    cmp al, 128
    jb short kmDone
    ; Ctrl+Tab and Ctrl+keypad star have their own scan codes.
    mov ah, al
kmScan:
    xor al, al
    ret

kmOther:
    cmp al, 0x57
    jb short kmClassic
    cmp al, 0x58
    ja short kmExtended
    add ah, 0x2e
    mov bx, 0x0202
    jmp short kmFn
kmClassic:
    cmp al, 0x47
    jae short kmNav
    sub al, 0x3b
    cmp al, 9
    ja short kmNone
    mov bx, 0x190a
kmFn:
    ; BH = Shift delta, BL = spacing to Ctrl and then Alt.
    or dl, dl
    je short kmScan
    add ah, bh
    cmp dl, 4
    jb short kmScan
    add ah, bl
    cmp dl, 8
    jb short kmScan
    add ah, bl
    jmp short kmScan

kmExtended:
    cmp al, 0x9c
    jne short kmSlash
    ; AH = Alt scan, AL = plain character, BX = Ctrl word.
    mov ax, 0xa60d
    mov bx, 0xe00a
    jmp short kmChoose
kmSlash:
    cmp al, 0xb5
    jne short kmNav
    mov ax, 0xa42f
    mov bx, 0x9500
kmChoose:
    cmp dl, 8
    jae short kmScan
    mov ah, 0xe0
    cmp dl, 4
    jb short kmRet
    mov ax, bx
kmRet:
    ret

kmNav:
    and al, 127
    sub al, 0x47
    cmp al, 12
    ja short kmBad
    xor bh, bh
    mov bl, al
    add bx, kmPad
    mov al, [bx]
    cmp ah, 128
    jb short kmNum
    ; There is no E0 minus, center or plus key in the navigation cluster.
    cmp al, 46
    jb short kmBad
    cmp al, 53
    je short kmBad
    and ah, 127
    cmp dl, 8
    jb short kmArrow
    add ah, 0x50
    jmp short kmNoChar
kmArrow:
    mov al, 0xe0
    cmp dl, 4
    jb short kmRet
    jmp short kmNavCtrl
kmNum:
    cmp dl, 8
    jae short kmAltPad
    cmp dl, 4
    jb short kmNumShift
    xor al, al
kmNavCtrl:
    mov ah, [bx+13]
    ret
kmNoChar:
    xor al, al
    ret
kmAltPad:
    cmp al, 46
    jb short kmNoChar
kmBad:
    xor ax, ax
    ret
kmNumShift:
    cmp al, 46
    jb short kmRet
    or dl, dl
    je short kmNumCheck
    xor dh, 32
kmNumCheck:
    and dh, 32
    je short kmNoChar
    ret

kmPad:
    db '789-456+1230.'
    db 0x77,0x8d,0x84,0x8e,0x73,0x8f,0x74,0x90,0x75,0x91,0x76,0x92,0x93
kmPlain:
    db 0,27,'1234567890-=',8,9
    db 'qwertyuiop[]',13,0,'asdfghjkl',59,39,96,0,92
    db 'zxcvbnm',44,46,47,0,42,0,32
kmUpper:
    db 0,27,'!@#$%^&*()_+',8,0
    db 'QWERTYUIOP{}',13,0,'ASDFGHJKL',58,34,126,0,124
    db 'ZXCVBNM<>?',0,42,0,32
kmControl:
    db 0,27,0,0,0,0,0,30,0,0,0,0,31,0,127,0x94
    db 17,23,5,18,20,25,21,9,15,16,27,29,10,0,1,19,4,6,7,8,10,11,12,0,0,0,0,28
    db 26,24,3,22,2,14,13,0,0,0,0,0x96,0,32
kmEnd:
