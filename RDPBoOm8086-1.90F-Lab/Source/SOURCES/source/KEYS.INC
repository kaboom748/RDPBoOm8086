; RDPBoOm 8086 keyboard engine. No I/O, vector hooks, BIOS writes or reset.
; DS=CS, DF=0. BP, SP, segment registers preserved. AX input =
; AH 0 release held, 1 down, 2 up, 3 repeat, 4 open with AL=lock bits,
;    5 close, 6 suspend, 7 resume. Control events are local only.
; AL Set 1 make, bit 7 denotes E0, FF=Pause, C6=Break (normalized input).
; Return AH=virtual BIOS flags. AL 0 ignored, 1 state only, 2 DX key word,
; 3 reset combination, 4 break, 5 pause. DX=0 unless AL=2.
; One serialized caller. A fresh local open is needed after disconnect.
kbStep:
    xor dx, dx
    mov si, kbMode
    cmp ah, 4
    jb short kbCheckSession
    je short kbOpen
    sub ah, 5
    je short kbClose
kbSuspend:
    ; 6 and 7 require modes 1 and 2 respectively, then swap them.
    cmp ah, 2
    ja short kbNo
    cmp [si], ah
    jne short kbNo
    mov al, 3
    sub al, ah
    jmp short kbTransition
kbClose:
    mov [si], dx
    jmp short kbClear
kbOpen:
    cmp [si], dh
    jne short kbNo
    mov [kbFlags], al
kbActive:
    mov al, 1
kbTransition:
    mov [si], al
kbClear:
    and byte [si+1], 0x70
    push es
    push ds
    pop es
    mov di, kbNumber
    xor ax, ax
    mov cx, 17
    rep stosw
    pop es
kbYes:
    mov al, 1
    jmp short kbEmpty
kbNo:
kbIgnore:
    xor al, al
kbEmpty:
    xor dx, dx
kbOut:
    mov ah, [si+1]
    ret

kbCheckSession:
    cmp byte [si], 1
    jne short kbNo
    or ah, ah
    je short kbClear
kbIndex:
    ; AH is the edge. CL=bit index, DL=mask, BX=byte address.
    mov cl, al
    and cl, 7
    mov dl, 1
    shl dl, cl
    mov bl, al
    xor bh, bh
    mov cl, 3
    shr bl, cl
    add bx, kbHeld
kbFindExt:
    ; One constant-time validity check, at the same bit position
    ; as the key in the live bitmap. No prefix can escape it.
    mov cl, [bx+32]
    and cl, dl
    je short kbIgnore
    ; If valid, CL still contains the one-bit mask.
    and cl, [bx]
    je short kbNew
kbOld:
    cmp ah, 2
    jb short kbIgnore
    ja short kbChanged
    jmp short kbToggle
kbNew:
    cmp ah, 1
    jne short kbIgnore
kbToggle:
    xor [bx], dl
kbChanged:
    cmp al, 0x1d
    jb short kbRegular
    ; Track both sides. Releasing one does not release its partner.
    mov di, kbSpecial
kbFind:
    mov cx, [di]
    or cl, cl
    je short kbRegular
    cmp al, cl
    je short kbSpecialHit
    inc di
    inc di
    jmp short kbFind
kbSpecialHit:
    cmp ah, 3
    je short kbIgnore
    cmp ah, 2
    je short kbRelease
    cmp ch, 16
    jae short kbDrop
kbMod:
    or [si+1], ch
kbChangedOK:
    jmp short kbYes
kbRelease:
    cmp ch, 16
    jae short kbChangedOK
    cmp ch, 4
    jb short kbDrop
    ; For Ctrl / Alt the other side lives 128 bits away.
    cmp al, 128
    jb short kbOther
    sub bx, 32
kbOther:
    and dl, [bx+16]
    jne short kbChangedOK
kbDrop:
    xor [si+1], ch
    cmp ch, 8
    jne short kbChangedOK
    mov dl, [si+2]
    mov [si+2], dh
    or dl, dl
    je short kbChangedOK
    jmp near kbWord

kbRegular:
    mov ch, [si+1]
    mov cl, ch
    and cl, 12
    ; A trapped Del stays consumed until its own release, even if the
    ; modifiers come up first. Latch keypad and enhanced Del separately.
    mov bl, 1
    cmp al, 0x53
    je short kbDelete
    inc bx
    cmp al, 0xd3
    jne short kbNotDelete
kbDelete:
    cmp ah, 2
    jne short kbDeleteDown
    xor bl, 255
    and [si+3], bl
    jmp short kbChangedOK
kbDeleteDown:
    mov bh, [si+3]
    and bh, bl
    jne short kbIsHeld
    cmp cl, 12
    jne short kbNormal
    or [si+3], bl
kbIsHeld:
    mov al, 3
    jmp short kbTrap
kbNotDelete:
    cmp ah, 2
    je short kbChangedOK
    cmp al, 0xc6
    je short kbBreak
    cmp al, 255
    jne short kbDigits
    mov al, 5
    and cl, 4
    je short kbTrap
kbBreak:
    mov al, 4
kbTrap:
    mov [si+2], dh
    cmp ah, 3
    jne short kbTrapDone
    xor al, al
kbTrapDone:
    jmp near kbEmpty
kbDigits:
    cmp cl, 8
    jne short kbNormal
    mov bl, al
    sub bl, 0x47
    cmp bl, 11
    ja short kbNormal
    xor bh, bh
    add bx, kmPad
    mov dl, [bx]
    sub dl, 48
    jb short kbNormal
    mov al, 10
    mul byte [si+2]
    add al, dl
    mov [si+2], al
    jmp near kbYes
kbNormal:
    mov [si+2], dh
    mov ah, ch
    call kmWord
    mov dx, ax
    or ax, ax
    jne short kbWord
    jmp near kbYes
kbWord:
    mov al, 2
    jmp near kbOut
kbSpecial:
    db 0x36,1,0x2a,2,0x1d,4,0x9d,4,0x38,8,0xb8,8
    db 0x46,16,0x45,32,0x3a,64,0
; SI-relative for the entire call. Offsets 0..3, then the held bitmap.
kbMode:
    db 0
kbFlags:
    db 0
kbNumber:
    db 0
kbConsumed:
    db 0
kbHeld:
    times 32 db 0
kbStateEnd:
; One bit per permitted make. The second half covers E0, Break and Pause.
; Keep immediately after the 32-byte held map. Low bit is the first code.
kbExt:
    db 0xfe,255,255,255,255,255,255,255
    db 255,255,0xcf,1,0,0,0,0
    db 0,0,0,0x30,0,0,0xa0,1
    db 0xc0,0xab,15,0,0,0,0,0x80
%include "KEYMAP.INC"
kbEnd:
