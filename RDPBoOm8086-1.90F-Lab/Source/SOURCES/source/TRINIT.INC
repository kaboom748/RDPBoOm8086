; Startup only. ES:SI is the bounded CONFIG.SYS string, DS points to us.
; Numeric bytes 1..5 end literals and double as transport identifiers.
; Match the longer AUTO token first. parse checks the trailing delimiter.
triWords:
    db 'AUTO=COM',2,'AUTO',1,'LANONLY',3,'COMONLY',4,'OFF',5,0
trPacket:
    db 0
trRead:
    mov di, triWords
    mov bx, si
    mov dx, cx
triMatch:
    mov al, [di]
    cmp al, 6
    jb short triFound
    call readChar
    cmp al, 61
    je short triLiteral
    and al, 0xdf
triLiteral:
    cmp al, [di]
    jne short triSkip
    inc di
    jmp short triMatch
triSkip:
    mov al, [di]
    inc di
    cmp al, 6
    jae short triSkip
    mov si, bx
    mov cx, dx
    cmp byte [di], 0
    jne short triMatch
    clc
    ret
triFound:
    cmp byte [trMode], 0
    je short triSave
    call invalid
    stc
    ret
triSave:
    mov [trMode], al
    stc
    ret

; Resolve profiles only after all options have been parsed. A conflicting
; switch must never silently turn on communications or take a shared IRQ.
trConfigure:
    mov al, [trMode]
    or al, al
    je short triDone
    mov ah, [skOnly]
    or ah, [forceBios]
    jne short triReject
    cmp byte [wsKeyText], 0
    je short triReject
    cmp byte [selCom], 50
    ja short triReject
    mov byte [tx], 1
    cmp al, 4
    je short triSerial
    cmp al, 5
    je short triQuiet
%ifdef COM190
    jmp short triReject
%else
    cmp al, 3
    je short triQuiet
    mov byte [skAuto], 1
    jmp short triNetwork
%endif
triQuiet:
    cmp byte [skAuto], 0
    jne short triReject
%ifdef COM190
    jmp short triStandalone
%else
triNetwork:
    mov byte [lanWeb], 1
    cmp byte [lanOwner], 0
    jne short triDone
    ; No address specified. Use the regular DHCP path, including retries.
    mov byte [lanOwner], 1
    mov byte [leaseState], 1
    or byte [enableLog], 2
    ret
%endif
triSerial:
    mov byte [skAuto], 1
triStandalone:
    test byte [enableLog], 2
    jne short triReject
    cmp byte [trPacket], 0
    jne short triReject
%ifdef COM190
    ; The compact image has no Ethernet code.
    mov byte [skOnly], 1
    or byte [enableLog], 2
%else
    ; FULL keeps the option of waking Ethernet later. No packet probe,
    ; receive or DHCP work runs while serial is the sole enabled link.
    mov ah, [lanWeb]
    or ah, [lanOwner]
    jne short triReject
    jmp short triNetwork
%endif
triDone:
    ret
triReject:
    jmp near invalid

%ifdef COM190
%include "TRSHOW.INC"
%endif
