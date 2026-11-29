# SPY V th�ch nghi � th? nghi?m neural v1

Ng�y t?o: 29/11/2026. Ch? SPYUSDT M15. Th�m ��?ng n�t �?t xanh ng?c/h?ng
trong pane SPY V v� n�t **SPY V th�ch nghi: B?T/T?T**. N�t L�u setup l�u l?a
ch?n n�y c�ng c�c l?a ch?n hi?n c�. SPY V g?c, m�u n?n, H1, ??OI, ?Taker NF
v� TK V2 ti?p t?c d�ng ngu?n EWMA c? �?nh.

## C�ch t�nh

�?u v�o th�n n?n v?n l� `abs(close-open)` thay volume. M?ng MLP tanh 21�16�9
d�ng OHLCV SPY, taker quote flow, c?a s? gi� qu� kh?, phi�n New York v� taker
flow QQQ. M?ng tr?n 9 b? tham s? c? �?nh: alpha trong
`[0.15, 0.2928932188, 0.55]`, ng�?ng trung t�nh trong `[0, 0.06, 0.12]`.
C�c tr?ng s? tr?n ��?c h?c, kh�ng ph?i tr?ng s? t? �?t mang t�n AI.

Alpha �i?u ch?nh EWMA tr�?c b�?c chuy?n Strength v� �nh x? phi�n c?a engine
hi?n t?i. Ng�?ng �p d?ng sau �nh x?: `sign(S) * max(0, abs(S)-h)`.
Ng�?ng t?o v�ng trung t�nh, kh�ng ph?i d? b�o x�c su?t v� kh�ng t�ng bi�n �?.
Ch�a s? d?ng OI v? kh�ng c� l?ch s? OI �?ng b? trong b? hu?n luy?n n�y.
Kh�ng s? d?ng c�c c?m t�ch l?y ph? thu?c m�u c?a ch�nh SPY V, ho?c �i?m H1
��?c g�n ng�?c v�o c�c n?n �?u gi?.

Tr?ng s? c? �?nh trong `../../spy-adaptive-model.mjs`. Suy lu?n ch?y c?c b?
trong tr?nh duy?t, kh�ng g?i API AI. M?i l?n n?n live thay �?i, t�nh l?i t?
d? li?u n?n thay v? t�ch l?y l?i tr?ng th�i c?a l?n c?p nh?t tr�?c. N?n live
ghi �t?m�. Khi �?t chu?i, kh?i �?ng l?i c?a s? c?n thi?t; kh�ng n?i qua �i?m
thi?u. ��?ng th? kh�ng v? tr�n giai �o?n h?c v� ch?n m� h?nh (tr�?c 01/10).
N?p th�m l?ch s? c? ho?c s?a d? li?u ngu?n v?n c� th? l�m thay �?i c�c ph�p
chu?n h�a ph? thu?c c?a s?; ki?m th? kh�ng-s?a-qu�-kh? ch? �p d?ng khi gi?
nguy�n d? li?u �?u v�o qu� kh? v� th�m/thay n?n t��ng lai.

## Hu?n luy?n v� ki?m tra

- H?c: th�ng 4�8/2026, 5.548 m?u �? l?ch s? thu?c PRE/RTH/POST.
- Ch?n epoch: th�ng 9/2026, 1.147 m?u; seed 1729; epoch ��?c ch?n: 100.
- Ki?m tra gi? ri�ng: th�ng 10 t?i h?t 12/11/2026, 1.332 m?u.
- Nh?n: bi?n �?ng close sau 4 M15 so v?i ATR hi?n t?i; trung t�nh n?u d�?i
  0,5 ATR. M?u c� nh?n t��ng lai v�?t ranh gi?i t?p b? lo?i.
- M?ng h?c ph�n ph?i �u ti�n c�c b? l?c t? sai s? nh?n v� ph?t �?o d?u.
  B? chu?n h�a ch? fit tr�n t?p h?c. Kh�ng d�ng t?p ki?m tra �? ch?n epoch.

K?t qu? tr�n 1.332 m?u ki?m tra:

| Ch? ti�u | EWMA g?c | Th�ch nghi c�ng th?c | Neural th? |
| --- | ---: | ---: | ---: |
| S? l?n �?i h�?ng kh�c 0 | 123 | 84 | 106 |
| �?i l?i trong t?i �a 4 n?n | 38 | 9 | 23 |
| ��ng h�?ng tr�n m?u c? nh?n v� �?u ra kh�c 0 | 46,53% | 47,21% | 46,73% |
| T? l? m?u ��?c ch?m h�?ng tr�n t?ng m?u | 67,12% | 59,16% | 62,01% |
| MSE �?u ra clip �1 so v?i nh?n ?1/0/+1 | 0,9806 | 0,9239 | 0,9150 |

��y kh�ng ph?i t? l? th?ng l?nh. C�c b? l?c c� t?p d? b�o kh�c nhau do v�ng
trung t�nh; kh�ng th? suy ra l?i th? t? ri�ng t? l? ��ng. MSE c?ng ��?c l?i
khi co bi�n �?, n�n ph?i xem c�ng s? l?n �?i d?u v� �? ph?. NN gi?m s? l?n
�?o nh�ng ch�a v�?t r? b? l?c c�ng th?c. Ch�a ��nh gi� �? tr? tr�n t?p s?
ki?n �?o chi?u, replay trong n?n, chi ph� giao d?ch hay l?i nhu?n. Kh�ng t?
�?ng thay ngu?n TK V2. Xem s? li?u theo th�ng trong `evaluation.json`.

## T�i l?p

T? th� m?c g?c repository:

```sh
node netflow-stumpy/research/spy-adaptive/dataset.mjs
python netflow-stumpy/research/spy-adaptive/train.py
node netflow-stumpy/research/spy-adaptive/evaluate.mjs
node --test netflow-stumpy/tests/spy-adaptive.test.mjs
```

Python c?n numpy. `dataset.json` l� �?u ra trung gian, kh�ng ��a v�o repository.
C�c snapshot ngu?n trong `data/binance/m15` �? t?n t?i trong repository.
`training-summary.json` ghi hash dataset v� l?ch s? loss. Vi?c c?p nh?t kho
snapshot ho?c engine c� th? thay �?i k?t qu? t�i l?p v� c?n hu?n luy?n l?i.

## Ki?m ch?ng ph?n m?m

Ki?m th? x�c nh?n t�nh h?u h?n v� gi?i h?n tham s?, kh�ng �?i �?u ra n?n c?
khi s?a/th�m n?n t��ng lai, c?p nh?t n?n live kh�ng c?ng l?p, warmup sau gap,
kh?p ph�p nh�n ma tr?n MLP, b?t/t?t v� ?n tr�n khung/m? kh�ng h? tr?.
Ch�a x�c minh tr?c ti?p hi?n th? tr�n tr?nh duy?t: c�ng c? ki?m tra UI b?
d?ng v? kh�ng x�c �?nh ch?c URL Windows; truy c?p localhost t? tr?nh duy?t
ki?m tra c?ng kh�ng k?t n?i ��?c. Kh�ng coi ki?m th? m� ph?ng UI l� ?nh ch?p
ho?c ki?m ch?ng tr?nh duy?t th?t.
