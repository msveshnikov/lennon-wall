"""Выравнивание фото стены: четыре угла плоскости -> прямоугольник с настоящими пропорциями."""
import numpy as np, cv2
def homography(quad, W=1.0, H=1.0):
    return cv2.getPerspectiveTransform(np.float32([[0,0],[W,0],[W,H],[0,H]]), np.float32(quad))
def aspect(quad, size, f):
    """Ширина к высоте настоящего прямоугольника при фокусе f в пикселях"""
    Ki = np.linalg.inv(np.array([[f,0,size[0]/2],[0,f,size[1]/2],[0,0,1.]]))
    a = Ki @ homography(quad); a1, a2 = a[:,0], a[:,1]
    return np.linalg.norm(a1)/np.linalg.norm(a2), abs(a1@a2)/np.linalg.norm(a1)/np.linalg.norm(a2)
