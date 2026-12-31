; WebSocket handshake. /rdp closes after the first inventory message.
; /maj, /view and /keys return DX = 2, 3 and 4 in builds that support them.
; Full 1.54 adds /desk at DX = 0104h (keyboard plus mouse permission).
; /live returns DX=1 so TCP can append the first live status frame.
; SI,CX = one complete request. DI = separate 384-byte caller buffer.
; DS = ES = CS. CX = response byte count, zero if the request is invalid.
; The output is also all parser and SHA-1 scratch space. No DOS calls,
; resident work arrays, interrupt masking or retained client state.
%ifdef VIEW150
wsEarly:
    xor cx, cx
    ret
%endif
wsReply:
    cld
    cmp cx, 21
    jb short wsEarly
    cmp cx, 1536
    ja short wsEarly
    cmp di, 0xfe80
    ja short wsEarly
    add cx, si
    jb short wsEarly
    mov bx, di
    xor bp, bp
    mov [bx+24], cx
%ifdef FULL170
    mov [bx+26], bp
%else
    mov byte [bx+26], 0
%endif
%ifdef FULL154
    ; Compare the common prefix and suffix only once. The index in
    ; the length-prefixed table is the transport's service number.
    mov di, wsGet
    mov cx, 5
    repe cmpsb
    jne short wsEarly
wsRoute:
    mov cl, [di]
    inc di
    push si
    repe cmpsb
%ifdef FULL170
    pop ax
    je short wsMatched
    xchg ax, si
%else
    pop ax
    je short wsMatched
    mov si, ax
%endif
    add di, cx
    inc bp
%ifdef FULL155
%ifdef FULL170
    cmp bp, 8
%else
    cmp bp, 7
%endif
%else
    cmp bp, 6
%endif
    jb short wsRoute
    jmp short wsEarly
wsMatched:
    cmp bp, 2
    jb short wsSuffix
    cmp byte [wsKeyText], 0
    je short wsEarly
%ifdef FULL155
    cmp bp, 5
    jb short wsSuffix
    mov ax, bp
    sub al, 4
    mov ah, al
    mov al, 4
    mov bp, ax
%else
    cmp bp, 5
    jne short wsSuffix
    ; DL selects the same keyboard states. DH requires LAN DESK.
    mov bp, 0x0104
%endif
wsSuffix:
%else
    mov di, wsGet
    mov cx, 8
    cmp byte [si+5], 109
    jne short wsCheckLive
    cmp byte [wsKeyText], 0
    je short wsBad
    mov di, wsMajGet
    mov bp, 2
    jmp short wsRequestLine
wsCheckLive:
%ifdef VIEW150
%ifdef FULL153
    mov di, vwGet
    mov bp, 3
    cmp byte [si+5], 118
    je short rkMatch
    cmp byte [si+5], 107
    jne short rkOther
    mov di, rkGet
    inc bp
rkMatch:
    cmp byte [wsKeyText], 0
    je short wsEarly
    inc cx
%else
    cmp byte [si+5], 118
    jne short vwNotView
    ; A configured and matching key is mandatory even if /live is open.
    cmp byte [wsKeyText], 0
    je short wsBad
    mov di, vwGet
    inc cx
    mov bp, 3
%endif
    jmp short wsRequestLine
%ifdef FULL153
rkOther:
    xor bp, bp
    mov di, wsGet
%endif
vwNotView:
%endif
    cmp byte [si+5], 108
    jne short wsRequestLine
    mov di, wsLiveGet
    inc cx
    inc bp
wsRequestLine:
    ; Match the shared suffix once for all request paths.
    repe cmpsb
    jne short wsBad
%endif
    mov di, wsHttp
    mov cl, 11
    repe cmpsb
    jne short wsBad
wsLine:
    mov dx, [bx+24]
    sub dx, si
%ifdef FULL170
    sub dx, 2
    jb short wsBad
    cmp word [si], 0x0a0d
    jne short wsName
    or dx, dx
%else
    cmp dx, 2
    jb short wsBad
    cmp word [si], 0x0a0d
    jne short wsName
    cmp dx, 2
%endif
    jne short wsBad
    mov al, 31
    cmp byte [wsKeyText], 0
    je short wsFlags
    mov al, 95
wsFlags:
    cmp [bx+26], al
    jne short wsBad
    jmp near wsBuild
%ifdef VIEW150
%else
wsEarly:
%endif
wsBad:
    xor cx, cx
    ret
wsName:
%ifdef FULL170
    mov di, bx
    add di, 28
    mov dx, di
    mov cx, 96
%else
    mov di, bx
    add di, 28
    mov cx, 96
%endif
wsNameByte:
    cmp si, [bx+24]
    jae short wsBad
    lodsb
    cmp al, 58
    je short wsColon
    cmp al, 45
    je short wsNameOK
    call wsAlnum
    jb short wsBad
wsNameOK:
    stosb
    loop wsNameByte
    jmp short wsBad
wsColon:
    cmp cx, 96
    je short wsBad
%ifdef FULL170
    stosb
    mov di, dx
    mov dx, si
%else
    stosb
    mov dx, si
%endif
%ifdef FULL155
    ; The three Sec-WebSocket fields share a prefix. The stored
    ; colon terminates every name, so a short one cannot collide.
%ifdef FULL170
    mov si, wsPrefix
%else
    mov di, bx
    add di, 28
    mov si, wsPrefix
%endif
    mov cl, 14
    repe cmpsb
    je short wsMatch
    mov si, wsFields
    mov di, bx
    add di, 28
wsMatch:
    lodsb
    or al, al
    je short wsValue
    mov cl, al
    lodsb
    push di
    repe cmpsb
    pop di
%else
    mov si, wsFields
wsMatch:
    lodsb
    or al, al
    je short wsValue
    mov cl, al
    lodsb
    mov di, bx
    add di, 28
    repe cmpsb
%endif
    je short wsKnown
    add si, cx
    jmp short wsMatch
wsKnown:
    cmp al, 32
    je short wsBad
    mov ah, [bx+26]
    and ah, al
    jne short wsBad
    or [bx+26], al
wsValue:
    mov [bx+27], al
    mov si, dx
    xor dx, dx
    xor di, di
%ifdef FULL155
wsValueByte:
    cmp si, [bx+24]
    jae short wsReject
    lodsb
    cmp al, 13
    je short wsCR
    cmp al, 9
    je short wsValueByte
    cmp al, 32
    jb short wsReject
    je short wsValueByte
    cmp al, 127
    jae short wsReject
%else
wsValueByte:
    cmp si, [bx+24]
    jae short wsBad
    lodsb
    cmp al, 13
    je short wsCR
    cmp al, 9
    je short wsValueByte
    cmp al, 32
    jb short wsBad
    je short wsValueByte
    cmp al, 127
    jae short wsBad
%endif
    or dx, dx
    jne short wsContent
    mov dx, si
    dec dx
wsContent:
    mov di, si
    jmp short wsValueByte
wsCR:
    cmp si, [bx+24]
    jae short wsReject
    lodsb
    cmp al, 10
    jne short wsReject
    push si
    mov si, dx
    mov cx, di
    sub cx, dx
    mov al, [bx+27]
    call wsCheck
    pop si
    jb short wsReject
    jmp near wsLine
wsReject:
    xor cx, cx
    ret

; ASCII alphanumeric only, fold letters to lower case.
wsAlnum:
    cmp al, 48
    jb short wsInvalid
    cmp al, 57
    jbe short wsOK
    or al, 32
    cmp al, 97
    jb short wsInvalid
    cmp al, 122
    ja short wsInvalid
wsOK:
    clc
    ret
wsInvalid:
    stc
    ret
wsCheck:
    or al, al
    je short wsOK
    cmp al, 64
    je short wsAccess
%ifdef FULL170
    jcxz wsInvalid
%else
    or cx, cx
    je short wsInvalid
%endif
    cmp al, 1
    jne short wsNonHost
    jmp near wsHost
wsNonHost:
    cmp al, 2
    je short wsVersion
    cmp al, 4
    je short wsKey
    jmp near wsProtocols
wsAccess:
    cmp cx, 33
    jne short wsInvalid
    lodsb
    cmp al, 107
    jne short wsInvalid
%ifdef FULL155
    mov di, wsKeyText
    mov cl, 32
%else
    mov di, wsKeyText
    mov cx, 32
%endif
    xor dx, dx
wsAccessByte:
    lodsb
    xor al, [di]
    or dl, al
    inc di
    loop wsAccessByte
%ifdef FULL170
    or dl, dl
    jne short wsInvalid
    ret
%else
    or dl, dl
    jne short wsInvalid
    clc
    ret
%endif
wsVersion:
    cmp cx, 2
    jne short wsInvalid
%ifdef FULL170
    cmp word [si], 0x3331
    jne short wsInvalid
    ret
%else
    cmp word [si], 0x3331
    jne short wsInvalid
    jmp short wsOK
%endif
; Exactly 16 decoded nonce octets, with canonical Base64 pad bits.
wsKey:
    cmp cx, 24
    jne short wsInvalid
    cmp word [si+22], 0x3d3d
    jne short wsInvalid
%ifdef FULL170
    ; Canonical final digits A and Q differ by bit 4, as do g and w.
    mov al, [si+21]
    and al, 0xef
    cmp al, 65
    je short wsCopyKey
    cmp al, 103
    jne short wsInvalid
%else
    mov al, [si+21]
    cmp al, 65
    je short wsCopyKey
    cmp al, 81
    je short wsCopyKey
    cmp al, 103
    je short wsCopyKey
    cmp al, 119
    jne short wsInvalid
%endif
wsCopyKey:
%ifdef FULL155
    mov di, bx
    mov cl, 22
%else
    mov di, bx
    mov cx, 22
%endif
wsKeyByte:
    lodsb
    stosb
    cmp al, 43
    je short wsNextKey
    cmp al, 47
    je short wsNextKey
    call wsAlnum
    jb short wsInvalid
wsNextKey:
    loop wsKeyByte
%ifdef FULL170
    movsw
    clc
    ret
%else
    mov word [di], 0x3d3d
    clc
    ret
%endif

; Upgrade must be websocket. Connection accepts Upgrade alone or
; together with keep-alive in either order, with optional whitespace.
wsProtocols:
%ifdef FULL170
    mov di, wsWebSocket
    mov ah, 9
    cmp al, 8
%else
    mov di, wsWebSocket
    cmp al, 8
%endif
    je short wsCompare
    xor dx, dx
%ifdef FULL155
wsConnection:
%ifdef FULL170
    mov di, wsUpgrade
    mov ah, 7
    mov al, [si]
%else
    mov di, wsUpgrade
    mov al, [si]
%endif
    or al, 32
    cmp al, 117
    jne short wsKeep
    or dl, dl
    jne short wsNo
    mov dl, 1
    jmp short wsCompare
wsKeep:
    or dh, dh
    jne short wsNo
%ifdef FULL170
    mov dh, 1
    mov ah, 10
    mov di, wsKeepAlive
wsCompare:
%else
    mov dh, 1
    mov di, wsKeepAlive
wsCompare:
    cmp byte [di], 0
    je short wsTokenEnd
%endif
%else
wsConnection:
    mov di, wsUpgrade
    mov al, [si]
    or al, 32
    cmp al, 117
    jne short wsKeep
    cmp dl, 0
    jne short wsNo
    mov dl, 1
    jmp short wsCompare
wsKeep:
    cmp dh, 0
    jne short wsNo
    mov dh, 1
    mov di, wsKeepAlive
wsCompare:
    mov al, [di]
    or al, al
    je short wsTokenEnd
%endif
%ifdef FULL170
    jcxz wsNo
    lodsb
    or al, 32
    scasb
    jne short wsNo
    dec cx
    dec ah
    jne short wsCompare
%else
    or cx, cx
    je short wsNo
    lodsb
    or al, 32
    cmp al, [di]
    jne short wsNo
    inc di
    dec cx
    jmp short wsCompare
%endif
wsTokenEnd:
    cmp byte [bx+27], 8
    jne short wsList
    or cx, cx
    jne short wsNo
    ret
wsList:
    or cx, cx
    jne short wsComma
    cmp dl, 1
    jne short wsNo
    ret
wsComma:
    lodsb
    dec cx
    cmp al, 44
    je short wsBetween
    cmp al, 32
    je short wsList
    cmp al, 9
    je short wsList
wsNo:
    stc
    ret
%ifdef FULL170
wsBetween:
    jcxz wsNo
%else
wsBetween:
    or cx, cx
    je short wsNo
%endif
    mov al, [si]
    cmp al, 32
    je short wsSkip
    cmp al, 9
    jne short wsConnection
wsSkip:
    inc si
    dec cx
    jmp short wsBetween

; IPv4/DNS authority syntax with optional decimal TCP port. Never use
; this untrusted header as a destination or echo it in the response.
wsHost:
    cmp cx, 259
    ja short wsNoHost
    xor dx, dx
wsHostByte:
    lodsb
    cmp al, 58
    je short wsPort
    cmp al, 46
    je short wsDot
    cmp al, 45
    je short wsHyphen
    call wsAlnum
    jb short wsNoHost
    mov dh, 0
    jmp short wsLabel
wsHyphen:
    or dl, dl
    je short wsNoHost
    mov dh, 1
%ifdef FULL155
wsLabel:
    inc dx
    cmp dl, 63
    ja short wsNoHost
    jmp short wsHostNext
wsDot:
    ; Reject zero-length labels and a trailing hyphen (DH=1).
    dec dx
    cmp dx, 62
    ja short wsNoHost
    xor dx, dx
wsHostNext:
    loop wsHostByte
wsPort:
    dec dx
    cmp dx, 62
    ja short wsNoHost
    cmp al, 58
%else
wsLabel:
    add dl, 1
    cmp dl, 63
    ja short wsNoHost
    jmp short wsHostNext
wsDot:
    cmp dx, 63
    ja short wsNoHost
    or dl, dl
    je short wsNoHost
    xor dx, dx
wsHostNext:
    loop wsHostByte
wsPort:
    cmp dx, 63
    ja short wsNoHost
    or dl, dl
    je short wsNoHost
    cmp al, 58
%endif
    jne short wsHostOK
    dec cx
    je short wsNoHost
    cmp cx, 5
    ja short wsNoHost
    xor di, di
wsPortDigit:
    lodsb
    sub al, 48
    cmp al, 9
    ja short wsNoHost
%ifdef FULL155
    ; The zero high word and carry check bound the port to 65535.
    xor ah, ah
    push ax
    mov ax, 10
    mul di
    pop di
    or dx, dx
    jne short wsNoHost
    add di, ax
    jb short wsNoHost
    loop wsPortDigit
%else
    cmp di, 6553
    ja short wsNoHost
    jne short wsPortNext
    cmp al, 5
    ja short wsNoHost
wsPortNext:
    xor ah, ah
    add di, di
    mov dx, di
    add di, di
    add di, di
    add di, dx
    add di, ax
    loop wsPortDigit
%endif
    or di, di
    je short wsNoHost
wsHostOK:
    clc
    ret
wsNoHost:
    stc
    ret

%ifdef FULL154
wsGet:
%ifdef FULL155
%ifdef FULL170
    ; Full 1.70 uses a distinct /text permission for drags.
%endif
    db 'GET /',3,'rdp',4,'live',3,'maj',4,'view',4,'keys',4,'desk',5,'click'
%ifdef FULL170
    db 4,'text'
%endif
%else
    db 'GET /',3,'rdp',4,'live',3,'maj',4,'view',4,'keys',4,'desk'
%endif
%else
wsGet:
    db 'GET /rdp'
wsMajGet:
    db 'GET /maj'
wsLiveGet:
    db 'GET /live'
%ifdef VIEW150
%ifdef FULL153
rkGet:
    db 'GET /keys'
%endif
vwGet:
    db 'GET /view'
%endif
%endif
wsHttp:
    db ' HTTP/1.1',13,10
%ifdef FULL155
wsPrefix:
    db 'sec-websocket-'
    db 8,2,'version:'
    db 4,4,'key:'
    db 9,64,'protocol:'
    db 0
wsFields:
    db 5,1,'host:'
%ifdef FULL170
    db 8,8
wsUpgrade:
    db 'upgrade:'
%else
    db 8,8,'upgrade:'
%endif
    db 11,16,'connection:'
    db 15,32,'content-length:'
    db 18,32,'transfer-encoding:'
    db 0
%else
wsFields:
    db 5,1,'host:'
    db 22,2,'sec-websocket-version:'
    db 18,4,'sec-websocket-key:'
    db 8,8,'upgrade:'
    db 11,16,'connection:'
    db 23,64,'sec-websocket-protocol:'
    db 15,32,'content-length:'
    db 18,32,'transfer-encoding:'
    db 0
%endif
%ifdef FULL170
wsKeepAlive:
    db 'keep-alive'
%else
wsKeepAlive:
    db 'keep-alive',0
wsUpgrade:
    db 'upgrade',0
wsWebSocket:
    db 'websocket',0
%endif
wsGuid:
    db '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
wsWebLine:
    db 13,10,'Sec-WebSocket-Protocol: k'
wsKeyText:
    times 32 db 0
wsResponse:
    db 'HTTP/1.1 101 Switching Protocols',13,10
%ifdef FULL170
    db 'Upgrade: '
wsWebSocket:
    db 'websocket',13,10
%else
    db 'Upgrade: websocket',13,10
%endif
    db 'Connection: Upgrade',13,10
    db 'Sec-WebSocket-Accept: '

; Exactly two SHA-1 blocks for the 24-byte client key and 36-byte GUID.
; The 384 bytes of output hold W[0..79], H[4..0], E..A in that order.
wsBuild:
    push bp
    mov bp, bx
    mov di, bp
    add di, 24
    mov si, wsGuid
    mov cx, 18
    rep movsw
    mov word [di], 0x0080
    mov word [di+2], 0
    mov si, wsInitial
    mov di, bp
    add di, 320
    mov cx, 10
    rep movsw
    call wsCompress
    mov di, bp
    xor ax, ax
    mov cx, 32
    rep stosw
    mov di, bp
    mov word [di+62], 0xe001
    call wsCompress
    mov di, bp
    mov si, wsResponse
    mov cx, 97
    rep movsb
    mov si, bp
    add si, 319
    mov byte [si], 0
    add si, 20
    mov cx, 27
    xor dx, dx
wsBase64:
    push cx
    mov cx, 6
    xor bx, bx
wsBit:
    or dh, dh
    jne short wsShift
    mov dl, [si]
    dec si
    mov dh, 8
wsShift:
    add dl, dl
    adc bx, bx
    sub dh, 1
    loop wsBit
    ; Encode a six-bit value without keeping a 64-byte alphabet.
    mov al, bl
    add al, 65
    cmp al, 90
    jbe short wsPut
    add al, 6
    cmp al, 122
    jbe short wsPut
    sub al, 75
    cmp al, 57
    jbe short wsPut
    mov al, 43
    cmp bl, 62
    je short wsPut
    mov al, 47
wsPut:
    stosb
    pop cx
    loop wsBase64
    mov al, 61
    stosb
    cmp byte [wsKeyText], 0
    je short wsEndHeaders
%ifdef FULL170
    mov si, wsWebLine
    mov cl, 59
%else
    mov si, wsWebLine
    mov cx, 59
%endif
    rep movsb
wsEndHeaders:
    mov ax, 0x0a0d
    stosw
    stosw
%ifdef FULL155
    pop dx
    mov si, vwWait
    cmp dx, 3
    jae short wsSendWait
    cmp dx, 2
    jne short wsInventory
    mov si, wsRBU
wsSendWait:
    mov cl, 3
    rep movsw
    jmp short wsReturn
wsRBU:
    db 0x81,4,'RBU1'
wsInventory:
    mov cx, wireEnd
    sub cx, wire
%else
    mov cx, wireEnd
    sub cx, wire
    pop dx
%ifdef VIEW150
    cmp dx, 3
%ifdef FULL153
    jb short vwNotWait
%else
    jne short vwNotWait
%endif
    mov si, vwWait
    mov cx, 3
    rep movsw
    jmp short wsReturn
vwNotWait:
%endif
    cmp dx, 2
    jne short wsInventory
    mov ax, 0x0481
    stosw
    mov ax, 0x4252
    stosw
    mov ax, 0x3155
    stosw
    jmp short wsReturn
wsInventory:
%endif
    cmp cx, 125
    ja short wsTooLong
    mov al, 0x81
    mov ah, cl
    stosw
    mov si, wire
    rep movsb
    or dx, dx
    jne short wsReturn
    mov ax, 0x0288
    stosw
    mov ax, 0xe803
    stosw
wsReturn:
    mov cx, di
    sub cx, bp
    ret
wsTooLong:
    xor cx, cx
    ret

; SHA-1 compression with pairs of 8086 words in little-endian order.
wsInitial:
    dw 0xe1f0,0xc3d2,0x5476,0x1032,0xdcfe,0x98ba,0xab89,0xefcd,0x2301,0x6745
wsK1:
    dw 0x7999,0x5a82
wsK2:
    dw 0xeba1,0x6ed9
wsK3:
    dw 0xbcdc,0x8f1b
wsK4:
    dw 0xc1d6,0xca62
wsCompress:
    mov si, bp
    mov cx, 16
wsSwap:
    mov ax, [si]
    mov dx, [si+2]
    mov [si], dh
    mov [si+1], dl
    mov [si+2], ah
    mov [si+3], al
    add si, 4
    loop wsSwap
    mov si, bp
    mov cx, 64
wsExpand:
    mov ax, [si]
    mov dx, [si+2]
    xor ax, [si+8]
    xor dx, [si+10]
    xor ax, [si+32]
    xor dx, [si+34]
    xor ax, [si+52]
    xor dx, [si+54]
    add ax, ax
    adc dx, dx
    adc ax, 0
    mov [si+64], ax
    mov [si+66], dx
    add si, 4
    loop wsExpand
    mov bx, bp
    add bx, 320
    mov si, bx
    mov di, bx
    add di, 20
    mov cx, 10
    rep movsw
    mov si, bp
    mov cx, 80
wsRound:
    call wsFunction
    push ax
    inc bx
    inc bx
    call wsFunction
    mov dx, ax
    pop ax
    dec bx
    dec bx
    add ax, [di]
    adc dx, [di+2]
    add ax, [si]
    adc dx, [si+2]
    add ax, [bx+20]
    adc dx, [bx+22]
    push si
    push cx
    mov si, [bx+36]
    mov di, [bx+38]
    mov cx, 5
wsFive:
    add si, si
    adc di, di
    adc si, 0
    loop wsFive
    add ax, si
    adc dx, di
    mov di, bx
    add di, 20
    mov si, di
    add si, 4
    mov cx, 16
    rep movsb
    mov [bx+36], ax
    mov [bx+38], dx
    mov ax, [bx+28]
    mov dx, [bx+30]
    mov cx, 2
wsThirty:
    mov si, ax
    shr si, 1
    rcr dx, 1
    rcr ax, 1
    loop wsThirty
    mov [bx+28], ax
    mov [bx+30], dx
    pop cx
    pop si
    add si, 4
    loop wsRound
    mov cx, 5
wsSum:
    mov ax, [bx+20]
    mov dx, [bx+22]
    add [bx], ax
    adc [bx+2], dx
    add bx, 4
    loop wsSum
    ret
; CX counts down. Calculate each 16-bit half with the same routine.
wsFunction:
    mov ax, [bx+28]
    xor ax, [bx+24]
    mov di, wsK1
    cmp cx, 60
    ja short wsChoose
    mov di, wsK2
    cmp cx, 40
    ja short wsParity
    mov di, wsK3
    cmp cx, 20
    ja short wsMajority
    mov di, wsK4
wsParity:
    xor ax, [bx+32]
    ret
wsChoose:
    and ax, [bx+32]
    xor ax, [bx+24]
    ret
wsMajority:
    and ax, [bx+32]
    mov dx, [bx+28]
    and dx, [bx+24]
    or ax, dx
    ret
