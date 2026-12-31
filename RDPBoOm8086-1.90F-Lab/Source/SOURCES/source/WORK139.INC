; DOS handles 0 and 1 must both belong to a local console.
; CF set for redirection, missing handles or failed IOCTL.
localConsole139:
    xor bx, bx
    mov ax, 0x4400
    int 0x21
    jb short conResult139
    and dl, 0x81
    cmp dl, 0x81
    jb short conResult139
    mov bx, 1
    mov ax, 0x4400
    int 0x21
    jb short conResult139
    and dl, 0x82
    cmp dl, 0x82
conResult139:
    ret

; After parsing, non-dialog commands have no path to the local preview,
; consent, sound or rehearsal code. Reuse it as fresh process scratch.
; Restore the 1.38 static templates without storing long runs of zeroes.
; A template record is length, destination offset, then literal bytes.
; A zero length terminates the list. REP leaves CX zero between records.
initWork139:
    push es
    push ds
    pop es
    cld
    mov di, work139
    xor ax, ax
    mov cx, 1903
    rep stosw
    mov si, templates139
initNext139:
    lodsb
    or al, al
    je short initReady139
    mov cl, al
    lodsw
    mov di, ax
    rep movsb
    jmp short initNext139
initReady139:
    pop es
    ret
templates139:
    db 12
    dw xfHead
    db '@XF10|S0000:'
    db 6
    dw dhPacket
    db 255,255,255,255,255,255
    db 33
    dw dhPacket+12
    db 8,0,0x45,0,1,72,0,0,0,0,64,17,0,0,0,0,0,0,255,255,255,255
    db 0,68,0,67,1,52,0,0,1,1,6
    db 1
    dw dhPacket+52
    db 128
    db 13
    dw dhPacket+278
    db 99,130,83,99,53,1,1,55,4,1,3,6,51
    db 13
    dw requestTLV
    db 50,4,0,0,0,0,54,4,0,0,0,0,255
    db 16
    dw frameHead
    db '@RS04|0000|0000|'
    db 6
    dw arp
    db 255,255,255,255,255,255
    db 10
    dw arpType
    db 8,6,0,1,8,0,6,4,0,1
    db 12
    dw ipType
    db 8,0,0x45,0,0,46,0,0,0,0,64,1
    db 26
    dw echo
    db 8,0,0,0,0x52,0x42,0,0,'RDPBoOm8086 LAN 03'
    db 4
    dw acMagic
    db 'RBA1'
    db 3
    dw measureEnd
    db 13,10,'$'
    db 0

; Check the EMS descriptor without querying an absent manager.
hasEms139:
    mov ax, 0x3567
    int 0x21
    mov ax, es
    cmp ax, 0x50
    jb short noEms139
    cmp ax, 0xf000
    jae short noEms139
    cmp word [es:10], 0x4d45
    jne short noEms139
    cmp word [es:12], 0x584d
    jne short noEms139
    cmp word [es:14], 0x5858
    jne short noEms139
    cmp word [es:16], 0x3058
    jne short noEms139
    clc
    ret
noEms139:
    stc
    ret

; /LAN and /APPLY have the same profile protocol. Return ZF for rc=0.
beginProfile139:
    push ds
    pop es
%ifdef APP140
    ; The ID, reply code and all hex fields are regenerated on use.
    mov si, answerPrefix140
    mov di, answerWire
    mov cx, 7
    rep movsw
    mov al, 124
    mov [di+12], al
    mov [di+25], al
    mov [di+58], al
    mov [di+60], al
    mov [di+77], al
    mov [di+86], al
    mov word [di+100], 0x0a0d
%endif
    mov di, myMAC
    xor ax, ax
    mov cx, 6
    rep stosw
    mov ax, [txn]
    inc ax
    mov [txn], ax
    mov di, questionId
    call hexword
    mov di, answerId
    mov ax, [txn]
    call hexword
    ret
requestProfile139:
    mov si, question
    mov di, questionCRC
    call frameCRC
    mov byte [rc], 1
    mov word [sendFrom], question
    mov word [sendTo], questionEnd
    mov byte [readProfile], 1
    call sendFrame
    mov byte [readProfile], 0
    cmp byte [rc], 0
    jne short profileReady139
    call acceptProfile
    cmp byte [rc], 0
profileReady139:
    ret

; Indicate transfer completion only, never update installation.
sent139:
    mov byte [xfType], 68
    mov byte [readProfile], 0
    call xfBuild
    jmp near sendFrame

consoleText139:
    call localConsole139
    jb short noText139
    jmp near textMode
noText139:
    ret
