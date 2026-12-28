from pathlib import Path

import cv2
import numpy as np

# Define path to the uploads directory in project root
BASE_DIR = Path(__file__).resolve().parents[2]
UPLOADS_DIR = BASE_DIR / "uploads"
UPLOADS_DIR.mkdir(exist_ok=True)


def save_registration_photo(candidate_id: int, image_bytes: bytes) -> str:
    image = cv2.imdecode(np.frombuffer(image_bytes, dtype=np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("The uploaded file is not a valid image.")

    height, width = image.shape[:2]
    if width < 160 or height < 120 or width > 4096 or height > 4096:
        raise ValueError("The registration image dimensions are not supported.")

    encoded_image = cv2.imencode(
        ".jpg",
        image,
        [cv2.IMWRITE_JPEG_QUALITY, 90],
    )[1]
    if not encoded_image.size:
        raise ValueError("The registration image could not be processed.")

    file_dest = UPLOADS_DIR / f"candidate_{candidate_id}.jpg"
    file_dest.write_bytes(encoded_image.tobytes())
    return str(file_dest)