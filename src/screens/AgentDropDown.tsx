import React, { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';

export type AgentOption = { value: string; label: string };

type Props = {
    options: AgentOption[];
    selected: string;
    onSelect: (value: string) => void;
};

export function AgentDropDown({ options, selected, onSelect }: Props) {
    const [open, setOpen] = useState(false);
    const current = options.find(o => o.value === selected);

    return (
        <>
            <Pressable style={styles.box} onPress={() => setOpen(true)}>
                <Text style={styles.value} numberOfLines={1}>
                    {current?.label ?? 'Select agent'}
                </Text>
                <Text style={styles.arrow}>▾</Text>
            </Pressable>

            <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
                <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
                    <View style={styles.sheet}>
                        <FlatList
                            data={options}
                            keyExtractor={o => o.value}
                            renderItem={({ item }) => (
                                <Pressable
                                    style={[styles.row, item.value === selected && styles.rowActive]}
                                    onPress={() => {
                                        onSelect(item.value);
                                        setOpen(false);
                                    }}>
                                    <Text style={[styles.rowText, item.value === selected && styles.rowTextActive]}>
                                        {item.label}
                                    </Text>
                                </Pressable>
                            )}
                        />
                    </View>
                </Pressable>
            </Modal>
        </>
    );
}

const styles = StyleSheet.create({
    box: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.card,
        borderRadius: 10,
        paddingHorizontal: 14,
        paddingVertical: 12,
        marginHorizontal: 12,
        marginTop: 12,
    },
    value: { flex: 1, fontSize: 15, color: colors.text, fontWeight: '600' },
    arrow: { fontSize: 16, color: colors.muted, marginLeft: 8 },
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 24 },
    sheet: { backgroundColor: colors.card, borderRadius: 12, maxHeight: '60%' },
    row: { paddingVertical: 14, paddingHorizontal: 16 },
    rowActive: { backgroundColor: colors.primarySoft },
    rowText: { fontSize: 15, color: colors.text },
    rowTextActive: { color: colors.primary, fontWeight: '700' },
});