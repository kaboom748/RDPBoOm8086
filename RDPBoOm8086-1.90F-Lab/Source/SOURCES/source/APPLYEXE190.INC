; Local foreground-only static profile request. The SYS demands a fresh
; physical F10 before applying. No file or boot configuration is changed.
%ifdef APP136
; A successful regular read leaves a manually released port alone.
acTake:
    db 'RBM1ON'
acGive:
    db 'RBM1OF'
acLoan:
    db 0
acControl:
    mov bx, [fd]
    mov cx, 6
    mov ax, 0x4403
    int 0x21
    jb short acCtlBad
    cmp ax, 6
    jne short acCtlBad
    clc
    ret
acCtlBad:
    stc
    ret
acRestore:
    cmp byte [acLoan], 1
    jne short acRestored
    dec byte [acLoan]
    mov dx, acGive
    call acControl
    jae short acRestored
    mov dx, acFailed
    call say
acRestored:
    ret
acFailed:
    db 'Check ECHO SSTA>RDPINFO before using serial KVM.',13,10,36
%endif
apClient:
    mov byte [exitCode], 1
    cmp byte [lanOwner], 2
    je short acResident
    mov dx, acUnavailable
    jmp near say
acResident:
    ; Require local console input and output; never accept redirected input.
%ifdef APP139
    call localConsole139
    jae short acConsole
%else
    xor bx, bx
    mov ax, 0x4400
    int 0x21
    jb short acNoConsole
    and dl, 0x81
    cmp dl, 0x81
    jne short acNoConsole
    mov bx, 1
    mov ax, 0x4400
    int 0x21
    jb short acNoConsole
    and dl, 0x82
    cmp dl, 0x82
    je short acConsole
%endif
acNoConsole:
    mov dx, acConsoleOnly
    jmp near say
acConsole:
    mov dx, acRequest
    call say
%ifdef APP139
    call beginProfile139
    call requestProfile139
    jne short acBadProfile
%else
    push ds
    pop es
    mov di, myMAC
    xor ax, ax
    mov cx, 12
    rep stosb
    inc word [txn]
    mov ax, [txn]
    mov di, questionId
    call hexword
    mov di, answerId
    mov ax, [txn]
    call hexword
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
    jne short acBadProfile
    call acceptProfile
    cmp byte [rc], 0
    jne short acBadProfile
%endif
    cmp byte [modeIP], 83
    je short acStatic
%ifdef APP136
    cmp byte [modeIP], 68
    jne short acBadProfile
    ; Never present the old lease as the proposed address. Only the
    ; optional ping target is echoed. RBD1 must carry 24 zero bytes.
    mov byte [acMagic+2], 68
    mov di, savedIP
    mov cx, 16
    xor ax, ax
    rep stosw
    mov si, autoPeer
    mov di, peerIP
    movsw
    movsw
    mov byte [rc], 22
    call answer
    mov dx, acDynamic
    call say
    jmp short acPrompt
%else
    mov byte [rc], 3
%endif
acBadProfile:
    call answer
    mov dx, acProfileFail
    jmp near say
acStatic:
    ; Code 16h means received, not committed. The serial browser may
    ; display the candidate while physical confirmation is pending.
    mov byte [rc], 22
    call answer
    mov dx, acAddress
    call say
    mov si, savedIP
    call acPrintAddress
    mov dx, acMask
    call say
    call acPrintAddress
%ifdef APP136
    mov dx, acGateway
    call say
    call acPrintAddress
acPrompt:
%endif
    mov dx, acConfirm
    call say
    push ds
    pop es
%ifdef APP136
    cmp byte [acMagic+2], 68
    je short acSubmit
%endif
    mov si, savedIP
    mov di, acPayload
    mov cx, 12
    rep movsw
%ifdef APP136
acSubmit:
%endif
    mov bx, [fd]
    mov dx, acMagic
    mov cx, 28
    mov ax, 0x4403
    int 0x21
    jb short acRejected
    cmp ax, 28
    jne short acRejected
    mov byte [exitCode], 0
    mov byte [rc], 23
    call answer
%ifdef APP136
    cmp byte [acMagic+2], 68
    jne short acStaticDone
    mov dx, acStarted
    jmp near say
acStaticDone:
%endif
    mov dx, acDone
    jmp near say
acRejected:
    mov byte [rc], 24
    call answer
    mov dx, acRefused
    jmp near say
acPrintAddress:
    mov cx, 4
acOctet:
    lodsb
    xor ah, ah
    call sayDec
    cmp cx, 1
    je short acLast
    mov al, 46
    call charBIOS
acLast:
    loop acOctet
    ret
%ifdef APP139
%else
acMagic:
    db 'RBA1'
acPayload:
    times 24 db 0
%endif
%ifdef APP140
acUnavailable:
    db 'LAN not ready. No change.',13,10,36
acConsoleOnly:
    db 'Use a DOS console. No change.',13,10,36
acDynamic:
    db 'Enable DHCP and drop current IP?',36
acStarted:
    db 'DHCP for this boot. Check ECHO IP>RDPINFO.',13,10,36
acGateway:
    db ' gateway ',36
acRequest:
    db 'Arm DHCP or static in Network & maintenance.',13,10,36
acProfileFail:
    db 'Missing or bad profile. No change.',13,10,36
%else
acUnavailable:
    db 'Resident LAN is not ready. Nothing changed.',13,10,36
acConsoleOnly:
    db 'A local DOS console is required. Nothing changed.',13,10,36
%ifdef APP136
acDynamic:
    db 'Enable DHCP and discard the current IPv4 address?',36
acStarted:
    db 'DHCP started for this boot. Check ECHO IP>RDPINFO for a lease.',13,10,36
acGateway:
    db ' gateway ',36
acRequest:
    db 'Arm a DHCP or static profile in Network & maintenance.',13,10,36
acProfileFail:
    db 'Missing or invalid profile. Nothing changed.',13,10,36
%else
acRequest:
    db 'Arm a STATIC profile in the serial Network page.',13,10,36
acProfileFail:
    db 'Static profile missing or invalid. Nothing changed.',13,10,36
%endif
%endif
acAddress:
    db 'Apply IP ',36
acMask:
    db ' mask ',36
%ifdef APP140
acConfirm:
    db 13,10,'Wait 1 s. Tap F10 locally. Esc cancels.',13,10,36
acDone:
    db 'IP updated for this boot only.',13,10,36
acRefused:
    db 'No change. Busy / BIOS / timeout / declined.',13,10,36
%else
acConfirm:
    db 13,10,'After one second press and release F10 locally. Esc cancels.',13,10,36
acDone:
    db 'Resident address updated for this boot only.',13,10,36
acRefused:
    db 'No change. Busy or unsupported BIOS or timeout or declined.',13,10,36
%endif
