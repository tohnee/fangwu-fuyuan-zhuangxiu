"""检查模型和配置的楼层契约，保留配置顺序。"""


def by_level(levels):
    result = {}
    for level in levels:
        key = level['id']
        if not isinstance(key, str) or not key or key in result:
            raise ValueError(f'无效或重复的楼层 ID: {key!r}')
        result[key] = level
    if not result:
        raise ValueError('楼层列表为空')
    return result


def aligned(reference, candidate):
    left, right = by_level(reference), by_level(candidate)
    if left.keys() != right.keys():
        raise ValueError(f'楼层不一致: 缺少 {sorted(left.keys() - right.keys())}, '
                         f'多出 {sorted(right.keys() - left.keys())}')
    return [(level, right[key]) for key, level in left.items()]
