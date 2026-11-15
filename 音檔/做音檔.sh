#!/bin/zsh
# 用 Mac 內建的「美佳」聲音做 8 個暫代音檔（4 位顧客 × 真心／嘲諷）。
# 語調靠 Mac 的朗讀指令調：
#   [[pbas N]] 音高（越大越高）  [[pmod N]] 起伏（0 = 平平的）
#   [[rate N]] 速度（每分鐘字數） [[slnc N]] 停頓 N 毫秒
# 想改語氣就改下面的句子，再執行：zsh 音檔/做音檔.sh
# 老師自己錄的檔案，用同樣檔名（例如 1-嘲諷.m4a）蓋過去就會直接用。
cd "${0:A:h}"
V="Meijia"

make() { # 檔名 句子
  say -v "$V" -o "/tmp/_fh_$$.aiff" "$2" && afconvert -f m4af -d aac "/tmp/_fh_$$.aiff" "$1.m4a" && rm "/tmp/_fh_$$.aiff"
  echo "做好 $1.m4a"
}

# 第二版語調（2026-11-15）：句子中間可以換音高，用來做「起伏的形狀」。
# 真心：自然偏快、明亮，句尾往上揚
# 嘲諷：前半低平冷淡 → 停頓 → 稱讚的字突然拉高、拖長 → 句尾往下掉（像在唱反調）
make 1-真心 "[[pbas 54]][[pmod 55]][[rate 195]]你們的服務，[[pbas 60]]真是[[emph +]][[pbas 66]]太好了！"
make 1-嘲諷 "[[pbas 38]][[pmod 5]][[rate 140]]你們的服務[[slnc 500]][[pbas 60]][[pmod 30]][[rate 90]]真是[[slnc 300]][[pbas 74]][[rate 50]]太[[slnc 120]][[pbas 46]][[rate 60]]好[[pbas 30]]了。"

make 2-真心 "[[pbas 62]][[pmod 70]][[rate 200]]哇！[[emph +]]好棒喔！[[pbas 68]]又一次！"
make 2-嘲諷 "[[pbas 72]][[pmod 40]][[rate 55]]哇[[slnc 400]][[pbas 52]][[rate 80]]好[[pbas 42]]棒[[pbas 32]]喔[[slnc 600]][[pmod 2]][[rate 120]]又一次。"

# 3 的嘲諷版其實是「放棄、受傷」：小聲往下沉，停很久
make 3-真心 "[[pbas 56]][[pmod 55]][[rate 200]]沒關係！我自己[[pbas 62]]想辦法就好！"
make 3-嘲諷 "[[pbas 42]][[pmod 8]][[rate 110]]沒關係[[slnc 800]][[pbas 35]][[pmod 3]][[rate 100]]我自己[[slnc 400]][[rate 90]]想辦法[[pbas 28]]就好。"

# 模糊案例：兩版只差一點點，故意讓人聽了也不確定
make 4-真心 "[[pbas 50]][[pmod 30]][[rate 170]]嗯，還可以啦。"
make 4-嘲諷 "[[pbas 46]][[pmod 20]][[rate 150]]嗯[[slnc 350]][[pbas 42]]還可以啦。"
