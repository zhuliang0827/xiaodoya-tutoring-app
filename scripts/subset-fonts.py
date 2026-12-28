#!/usr/bin/env python3
"""字体子集化：ZCOOL KuaiLe 仅保留固定标题字，Outfit 仅保留数字与 Tab 英文。"""
import os
from fontTools import subset

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(BASE, 'app', 'assets', 'fonts')
os.makedirs(OUT, exist_ok=True)

# 仅固定 UI 标题文案；动态中文（课程标题、老师评语、错题）不打包
DISPLAY_TEXT = (
    '小豆芽今天也要加油鸭今日任务进度今日课表共节本节课目标课程详情'
    '本周成长报告各科掌握度王老师的话课堂入口今天没有课数据读取异常'
    '重新加载请竖屏使用已回到首页再按一次返回键退出打卡成功已加入收藏'
    '取消收藏知道了关闭错题本好好休息明天继续加油已切到本周上周'
    '去打卡今日已打卡进入课堂查看课堂回放正在上课进入教室'
    '明天继续加油鸭！✦★✓·，。：（）“”'
    '一二三四五六日语数英'
)
NUM_TEXT = '0123456789.%/hHOMCLASREPO+T-: '

def run(src, text, dst):
    options = subset.Options()
    options.layout_features = ['*']
    options.name_IDs = ['*']
    font = subset.load_font(src, options)
    s = subset.Subsetter(options=options)
    s.populate(text=text)
    s.subset(font)
    subset.save_font(font, dst, options)
    print(f'{os.path.basename(dst)}: {os.path.getsize(dst)} bytes')

if __name__ == '__main__':
    run('/tmp/ZCOOLKuaiLe.ttf', DISPLAY_TEXT, os.path.join(OUT, 'zcool-kuaile-subset.ttf'))
    run('/tmp/Outfit-Bold.ttf', NUM_TEXT, os.path.join(OUT, 'outfit-bold-subset.ttf'))
    run('/tmp/Outfit-SemiBold.ttf', NUM_TEXT, os.path.join(OUT, 'outfit-semibold-subset.ttf'))
