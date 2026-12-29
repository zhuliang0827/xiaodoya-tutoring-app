#!/usr/bin/env python3
"""字体子集化：ZCOOL KuaiLe 仅保留固定标题文案，Outfit 仅保留数字/英文 Tab。动态中文（知识点名、题干）用系统字体。"""
import os
from fontTools import subset

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(BASE, 'app', 'assets', 'fonts')
os.makedirs(OUT, exist_ok=True)

DISPLAY_TEXT = (
    '小豆芽你好小朋友修改档案保存档案开始学习返回'
    '今天学这个先复习去复习已通关去教材看看本学期掌握情况教材目录'
    '练习错题复习下一题看结果确认答案再练一次回今天回错题本'
    '太棒了全对没关系再试一次完成啦继续加油练习完成错题复习完成这个知识点'
    '错题本要退出练习吗继续练退出练习切换孩子添加孩子管理档案'
    '找不到这个知识点这里暂时没有题目错题本是空的这一册的知识点都掌握啦'
    '学习报告各科掌握度薄弱知识点关于与数据来源数学语文英语'
    '欢迎来到小豆芽开始吧一年级二年级三年级四年级五年级六年级上下册'
    '请竖屏使用已回到首页再按一次返回键退出打卡成功已切到本周上周'
    '已清除本机数据档案已保存欢迎先给小朋友起个昵称吧'
    '✦★✓·，。：（）“”、？！—…'
    '0123456789'
)
NUM_TEXT = '0123456789.%/+-: ' + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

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
