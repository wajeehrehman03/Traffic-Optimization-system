from tos_worker.coco_eval_set import COCO_TO_TOS, select, yolo_lines


def test_coco_categories_map_to_tos_class_ids():
    assert COCO_TO_TOS == {3: 0, 4: 1, 6: 2, 8: 3}   # car, motorcycle, bus, truck


def test_yolo_lines_are_normalised_centre_boxes():
    img = {"width": 200, "height": 100}
    assert yolo_lines(img, [(2, (20, 10, 40, 20))]) == "2 0.200000 0.200000 0.200000 0.200000"


def test_select_tops_up_short_classes_and_reaches_min_images():
    img = lambda i: {"id": i, "file_name": f"{i}.jpg", "width": 10, "height": 10}
    val = ({1: img(1)}, {1: [(0, (0, 0, 1, 1))] * 5})                        # only cars in val
    train_imgs = {i: img(i) for i in range(10, 30)}
    train_boxes = {i: [(2, (0, 0, 1, 1))] if i < 15 else [(0, (0, 0, 1, 1))] for i in range(10, 30)}
    chosen = select(val, (train_imgs, train_boxes), min_test=2, seed=1, min_images=12)
    buses = sum(1 for *_, b in chosen for c, _ in b if c == 2)
    assert buses >= 2 / 0.8 and len(chosen) >= 12
    assert len({img["id"] for _, img, _ in chosen}) == len(chosen)          # no duplicates
