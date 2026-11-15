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

# 真心：音高高、起伏大、速度快、幾乎不停頓
# 嘲諷：音高低、平平的、慢、關鍵字前停頓、把稱讚的字拖長
make 1-真心 "[[pbas 58]][[pmod 70]][[rate 220]]你們的服務，真是太好了！"
make 1-嘲諷 "[[pbas 36]][[pmod 4]][[rate 150]]你們的服務[[slnc 600]][[rate 110]]真是[[slnc 450]][[rate 70]]太[[slnc 150]]好了。"

make 2-真心 "[[pbas 62]][[pmod 80]][[rate 230]]哇！好棒喔！又一次！"
make 2-嘲諷 "[[pbas 34]][[pmod 3]][[rate 90]]哇[[slnc 500]][[rate 100]]好棒喔[[slnc 600]][[rate 120]]又一次。"

make 3-真心 "[[pbas 56]][[pmod 60]][[rate 215]]沒關係！我自己想辦法就好！"
make 3-嘲諷 "[[pbas 34]][[pmod 2]][[rate 130]]沒關係[[slnc 700]][[rate 110]]我自己[[slnc 300]]想辦法就好。"

# 模糊案例：兩版只差一點點，故意讓人聽了也不確定
make 4-真心 "[[pbas 48]][[pmod 30]][[rate 170]]嗯，還可以啦。"
make 4-嘲諷 "[[pbas 44]][[pmod 20]][[rate 150]]嗯[[slnc 350]]還可以啦。"
