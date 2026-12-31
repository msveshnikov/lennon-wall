"""Шрифт интерфейса: python assets/svg/font.py <Rubik.ttf> <куда>. Rubik (OFL), толщина 600, латиница и кириллица. Нужен fonttools."""
import sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset
f = instancer.instantiateVariableFont(TTFont(sys.argv[1]), {"wght": 600}); o = subset.Options(); o.layout_features = ["kern", "mark", "mkmk"]; o.name_IDs = ["*"]
s = subset.Subsetter(o); s.populate(unicodes=[*range(0x20, 0x180), *range(0x400, 0x460), 0x490, 0x491, 0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x201e, 0x2026, 0x2022]); s.subset(f); f.save(sys.argv[2])
